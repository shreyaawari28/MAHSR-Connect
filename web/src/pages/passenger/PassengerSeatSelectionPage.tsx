import { CoachClass } from '@pravaha/contracts';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertCircle, ArrowRight, Clock, ShieldCheck } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { passengerApi, SeatItem } from '../../services/passengerApi';

export const PassengerSeatSelectionPage: React.FC = () => {
  const { scheduleId } = useParams<{ scheduleId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const numericScheduleId = Number(scheduleId);
  const fromCode = searchParams.get('from') || 'MUM';
  const toCode = searchParams.get('to') || 'SBR';
  const travelDate = searchParams.get('date') || new Date().toISOString().slice(0, 10);
  const passengerCount = Math.max(1, Math.min(6, Number(searchParams.get('passengers') || 1)));
  const initialClass = (searchParams.get('class') as CoachClass) || 'STANDARD';

  const [selectedClass, setSelectedClass] = useState<CoachClass>(initialClass);
  const [activeCoachCode, setActiveCoachCode] = useState<string>('');
  const [selectedSeatIds, setSelectedSeatIds] = useState<number[]>([]);
  const [lockExpiresAt, setLockExpiresAt] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [lockError, setLockError] = useState<string | null>(null);

  const seatsQuery = useQuery({
    queryKey: ['passenger', 'seats', numericScheduleId, travelDate, fromCode, toCode],
    queryFn: () => passengerApi.getSeats(numericScheduleId, travelDate, fromCode, toCode, 'LIVE'),
    enabled: Number.isFinite(numericScheduleId) && numericScheduleId > 0,
  });

  const coachesInClass = (seatsQuery.data?.coaches ?? []).filter(
    (c) => c.coachClass === selectedClass
  );
  const activeCoach =
    coachesInClass.find((c) => c.coachCode === activeCoachCode) ?? coachesInClass[0] ?? null;

  useEffect(() => {
    if (coachesInClass.length > 0 && !coachesInClass.some((c) => c.coachCode === activeCoachCode)) {
      setActiveCoachCode(coachesInClass[0].coachCode);
    }
  }, [coachesInClass, activeCoachCode]);

  useEffect(() => {
    if (!lockExpiresAt) {
      setSecondsLeft(0);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.floor((lockExpiresAt - Date.now()) / 1000));
      setSecondsLeft(rem);
      if (rem === 0) {
        setLockExpiresAt(null);
        void seatsQuery.refetch();
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [lockExpiresAt, seatsQuery]);

  const lockMutation = useMutation({
    mutationFn: () =>
      passengerApi.lockSeats({
        scheduleId: numericScheduleId,
        travelDate,
        seatIds: selectedSeatIds,
        originCode: fromCode,
        destinationCode: toCode,
        runMode: 'LIVE',
      }),
    onSuccess: (res) => {
      setLockError(null);
      setLockExpiresAt(new Date(res.lockExpiresAt).getTime());
      navigate(
        `/passenger/booking/${numericScheduleId}?from=${fromCode}&to=${toCode}&date=${travelDate}&class=${selectedClass}&seats=${selectedSeatIds.join(',')}&expires=${encodeURIComponent(res.lockExpiresAt)}`
      );
    },
    onError: (err: Error) => {
      setLockError(err.message);
      void seatsQuery.refetch();
    },
  });

  const toggleSeat = (seat: SeatItem) => {
    if (seat.status === 'OCCUPIED' && !seat.lockedByMe) return;
    setSelectedSeatIds((prev) => {
      if (prev.includes(seat.id)) return prev.filter((id) => id !== seat.id);
      if (prev.length >= passengerCount) return [...prev.slice(1), seat.id];
      return [...prev, seat.id];
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ fontSize: 12, color: '#8fd19e', fontWeight: 700 }}>
            {fromCode} → {toCode} • {travelDate} • Select {passengerCount} seat(s)
          </div>
          <h1 style={{ fontSize: 24, fontWeight: 800, margin: '4px 0 0' }}>Coach & Seat Selection</h1>
        </div>
        {secondsLeft > 0 && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 12px', borderRadius: 10, background: 'rgba(107, 144, 113, 0.2)', border: '1px solid rgba(107, 144, 113, 0.45)', fontSize: 13 }}>
            <Clock size={15} />
            <span>Lock expires in {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}</span>
          </div>
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {(['STANDARD', 'EXECUTIVE', 'BUSINESS'] as const).map((cls) => (
          <button
            key={cls}
            type="button"
            onClick={() => { setSelectedClass(cls); setSelectedSeatIds([]); }}
            className={`btn ${selectedClass === cls ? 'btn-primary' : 'btn-secondary'}`}
          >
            {cls}
          </button>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {coachesInClass.map((c) => (
          <button
            key={c.coachCode}
            type="button"
            onClick={() => setActiveCoachCode(c.coachCode)}
            className={`btn ${activeCoach?.coachCode === c.coachCode ? 'btn-primary' : 'btn-secondary'}`}
            style={{ padding: '6px 14px' }}
          >
            Coach {c.coachCode} ({c.layoutType})
          </button>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 12.5, color: 'var(--text-secondary)' }}>
        <span>🟩 Available</span>
        <span>🟦 Selected ({selectedSeatIds.length}/{passengerCount})</span>
        <span>🟨 Locked by You</span>
        <span>🟥 Occupied / Locked</span>
      </div>

      {lockError && (
        <div style={{ padding: 12, borderRadius: 10, background: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.4)', color: '#fca5a5', display: 'flex', gap: 8, alignItems: 'center', fontSize: 13.5 }}>
          <AlertCircle size={16} />
          <span>{lockError}</span>
        </div>
      )}

      {seatsQuery.isLoading && <div>Loading coach seat map…</div>}

      {activeCoach && (
        <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-subtle)', borderRadius: 14, padding: 18 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(64px, 1fr))', gap: 10 }}>
            {activeCoach.seats.map((seat) => {
              const isSelected = selectedSeatIds.includes(seat.id);
              const isOccupied = seat.status === 'OCCUPIED' && !seat.lockedByMe;
              const bg = isSelected
                ? '#2563eb'
                : seat.lockedByMe
                  ? '#d97706'
                  : isOccupied
                    ? 'rgba(239, 68, 68, 0.25)'
                    : 'rgba(16, 185, 129, 0.2)';
              const border = isSelected
                ? '#60a5fa'
                : seat.lockedByMe
                  ? '#fbbf24'
                  : isOccupied
                    ? 'rgba(239, 68, 68, 0.5)'
                    : 'rgba(16, 185, 129, 0.45)';

              return (
                <button
                  key={seat.id}
                  type="button"
                  disabled={isOccupied}
                  onClick={() => toggleSeat(seat)}
                  style={{
                    padding: '10px 6px',
                    borderRadius: 8,
                    background: bg,
                    border: `1px solid ${border}`,
                    color: '#fff',
                    cursor: isOccupied ? 'not-allowed' : 'pointer',
                    fontSize: 12.5,
                    fontWeight: 700,
                    opacity: isOccupied ? 0.55 : 1,
                  }}
                >
                  <div>{seat.seatNumber}</div>
                  <div style={{ fontSize: 10, opacity: 0.8 }}>{seat.seatType[0]}</div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ fontSize: 13.5, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
          <ShieldCheck size={16} style={{ color: '#8fd19e' }} />
          <span>Seats are atomically locked for 5 minutes when you proceed.</span>
        </div>
        <button
          type="button"
          disabled={selectedSeatIds.length !== passengerCount || lockMutation.isPending}
          onClick={() => lockMutation.mutate()}
          className="btn btn-primary"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}
        >
          <span>{lockMutation.isPending ? 'Locking Seats…' : 'Lock Seats & Continue'}</span>
          <ArrowRight size={16} />
        </button>
      </div>
    </div>
  );
};
