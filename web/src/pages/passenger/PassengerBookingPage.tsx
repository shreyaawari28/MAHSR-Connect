import { CoachClass } from '@pravaha/contracts';
import { useMutation } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Clock } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { usePassenger } from '../../context/PassengerContext';
import { passengerApi } from '../../services/passengerApi';

export const PassengerBookingPage: React.FC = () => {
  const { scheduleId } = useParams<{ scheduleId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, pushToast } = usePassenger();

  const numericScheduleId = Number(scheduleId);
  const fromCode = searchParams.get('from') || 'MUM';
  const toCode = searchParams.get('to') || 'SBR';
  const travelDate = searchParams.get('date') || new Date().toISOString().slice(0, 10);
  const coachClass = (searchParams.get('class') as CoachClass) || 'STANDARD';
  const seatIds = useMemo(
    () =>
      (searchParams.get('seats') || '')
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n > 0),
    [searchParams]
  );

  const [idempotencyKey] = useState(() =>
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `web-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );

  const [passengers, setPassengers] = useState(() =>
    seatIds.map((seatId, idx) => ({
      fullName: idx === 0 && user?.fullName ? user.fullName : '',
      age: 28,
      gender: 'OTHER' as 'MALE' | 'FEMALE' | 'OTHER',
      idType: 'AADHAAR' as 'AADHAAR' | 'PASSPORT' | 'PAN' | 'DRIVING_LICENSE',
      idLast4: '4210',
      seatId,
      accessibilityNeed: false,
    }))
  );
  const [error, setError] = useState<string | null>(null);

  const confirmMutation = useMutation({
    mutationFn: () =>
      passengerApi.createBooking({
        scheduleId: numericScheduleId,
        originCode: fromCode,
        destinationCode: toCode,
        travelDate,
        coachClass,
        idempotencyKey,
        runMode: 'LIVE',
        passengers,
      }),
    onSuccess: (res) => {
      pushToast({
        title: 'Booking Confirmed',
        description: `PNR ${res.booking.bookingRef} issued with signed QR ticket.`,
        variant: 'success',
      });
      navigate(`/passenger/tickets/${res.booking.id}`);
    },
    onError: (err: Error) => {
      setError(err.message);
    },
  });

  if (seatIds.length === 0) {
    return (
      <div style={{ padding: 24, background: 'var(--bg-secondary)', borderRadius: 12 }}>
        No seats selected. Please return to train search and lock your seats first.
      </div>
    );
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    confirmMutation.mutate();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 760 }}>
      <div>
        <div style={{ fontSize: 12, color: '#8fd19e', fontWeight: 700 }}>
          {fromCode} → {toCode} • {travelDate} • {coachClass}
        </div>
        <h1 style={{ fontSize: 24, fontWeight: 800, margin: '4px 0 0' }}>Passenger Details & Confirmation</h1>
      </div>

      {error && (
        <div style={{ padding: 12, borderRadius: 10, background: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.4)', color: '#fca5a5', display: 'flex', gap: 8, alignItems: 'center' }}>
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {passengers.map((p, idx) => (
          <div key={p.seatId} style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-subtle)', borderRadius: 14, padding: 18, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
            <div style={{ gridColumn: '1 / -1', fontWeight: 700, fontSize: 14, color: '#8fd19e' }}>
              Passenger {idx + 1} (Seat ID #{p.seatId})
            </div>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13 }}>
              <span>Full Name</span>
              <input
                type="text"
                required
                minLength={2}
                value={p.fullName}
                onChange={(e) => {
                  const next = [...passengers];
                  next[idx] = { ...p, fullName: e.target.value };
                  setPassengers(next);
                }}
                placeholder="Passenger Full Name"
                className="ops-input"
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13 }}>
              <span>Age</span>
              <input
                type="number"
                required
                min={1}
                max={120}
                value={p.age}
                onChange={(e) => {
                  const next = [...passengers];
                  next[idx] = { ...p, age: Number(e.target.value) };
                  setPassengers(next);
                }}
                className="ops-input"
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13 }}>
              <span>Gender</span>
              <select
                value={p.gender}
                onChange={(e) => {
                  const next = [...passengers];
                  next[idx] = { ...p, gender: e.target.value as 'MALE' | 'FEMALE' | 'OTHER' };
                  setPassengers(next);
                }}
                className="ops-input"
              >
                <option value="MALE">Male</option>
                <option value="FEMALE">Female</option>
                <option value="OTHER">Other</option>
              </select>
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13 }}>
              <span>ID Last 4 Digits</span>
              <input
                type="text"
                required
                pattern="\d{4}"
                maxLength={4}
                value={p.idLast4}
                onChange={(e) => {
                  const next = [...passengers];
                  next[idx] = { ...p, idLast4: e.target.value };
                  setPassengers(next);
                }}
                className="ops-input"
              />
            </label>
          </div>
        ))}

        <div style={{ padding: 14, borderRadius: 12, background: 'rgba(59, 130, 246, 0.1)', border: '1px solid rgba(59, 130, 246, 0.35)', fontSize: 13, color: '#bfdbfe', display: 'flex', gap: 8, alignItems: 'center' }}>
          <Clock size={16} />
          <span>Demonstration Payment: No real money is collected. Confirming issues an authoritative signed MAHSR1 QR ticket in MongoDB.</span>
        </div>

        <button type="submit" disabled={confirmMutation.isPending} className="btn btn-primary" style={{ display: 'inline-flex', justifyContent: 'center', alignItems: 'center', gap: 8, padding: '12px 20px' }}>
          <CheckCircle2 size={17} />
          <span>{confirmMutation.isPending ? 'Confirming Reservation…' : 'Confirm Booking & Issue QR Ticket'}</span>
        </button>
      </form>
    </div>
  );
};
