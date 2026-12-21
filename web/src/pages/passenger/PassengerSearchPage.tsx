import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Clock, Search } from 'lucide-react';
import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { usePassenger } from '../../context/PassengerContext';
import { passengerApi } from '../../services/passengerApi';

export const PassengerSearchPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { stations } = usePassenger();

  const [fromCode, setFromCode] = useState(searchParams.get('from') || 'MUM');
  const [toCode, setToCode] = useState(searchParams.get('to') || 'SBR');
  const [travelDate, setTravelDate] = useState(
    searchParams.get('date') || new Date().toISOString().slice(0, 10)
  );
  const [passengers, setPassengers] = useState(
    Math.max(1, Math.min(6, Number(searchParams.get('passengers') || 1)))
  );

  const sameStation = fromCode === toCode;

  const searchQuery = useQuery({
    queryKey: ['passenger', 'search', fromCode, toCode, travelDate, passengers],
    queryFn: () =>
      passengerApi.searchTrains({
        from: fromCode,
        to: toCode,
        date: travelDate,
        passengers,
      }),
    enabled: !sameStation && Boolean(fromCode) && Boolean(toCode) && Boolean(travelDate),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchParams({
      from: fromCode,
      to: toCode,
      date: travelDate,
      passengers: String(passengers),
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <h1 style={{ fontSize: 24, fontWeight: 800, margin: 0 }}>Search High-Speed Trains</h1>

      <form
        onSubmit={handleSubmit}
        style={{
          background: 'var(--bg-secondary)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 14,
          padding: 18,
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
          gap: 12,
          alignItems: 'end',
        }}
      >
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
          <span>Origin</span>
          <select value={fromCode} onChange={(e) => setFromCode(e.target.value)} className="ops-input">
            {stations.map((s) => (
              <option key={s.code} value={s.code}>{s.name} ({s.code})</option>
            ))}
          </select>
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
          <span>Destination</span>
          <select value={toCode} onChange={(e) => setToCode(e.target.value)} className="ops-input">
            {stations.map((s) => (
              <option key={s.code} value={s.code}>{s.name} ({s.code})</option>
            ))}
          </select>
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
          <span>Date</span>
          <input type="date" value={travelDate} onChange={(e) => setTravelDate(e.target.value)} className="ops-input" />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
          <span>Passengers</span>
          <select value={passengers} onChange={(e) => setPassengers(Number(e.target.value))} className="ops-input">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <option key={n} value={n}>{n} {n === 1 ? 'Passenger' : 'Passengers'}</option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn btn-primary" style={{ height: 42, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
          <Search size={16} /> Find Trains
        </button>
      </form>

      {sameStation && (
        <div style={{ padding: 14, borderRadius: 10, background: 'rgba(245, 158, 11, 0.14)', border: '1px solid rgba(245, 158, 11, 0.4)', color: '#fcd34d', fontSize: 13.5 }}>
          Origin and destination stations must be different.
        </div>
      )}

      {searchQuery.isLoading && <div style={{ color: 'var(--text-secondary)' }}>Searching schedules and segment availability…</div>}
      {searchQuery.error && (
        <div style={{ padding: 14, borderRadius: 10, background: 'rgba(239, 68, 68, 0.12)', color: '#fca5a5' }}>
          {(searchQuery.error as Error).message}
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {searchQuery.data?.trains.map((t) => (
          <div
            key={t.scheduleId}
            style={{
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 14,
              padding: 18,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 16,
            }}
          >
            <div>
              <div style={{ fontSize: 12, color: '#8fd19e', fontWeight: 700 }}>
                {t.trainNumber} • {t.serviceType.replace('_', ' ')} • {t.direction}
              </div>
              <div style={{ fontSize: 19, fontWeight: 800, marginTop: 4 }}>{t.trainName}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 8, fontSize: 14 }}>
                <strong>{t.origin.departureTime} ({t.origin.code})</strong>
                <span style={{ color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Clock size={14} /> {t.durationMinutes} min
                </span>
                <strong>{t.destination.arrivalTime} ({t.destination.code})</strong>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              {t.availability.map((av) => (
                <button
                  key={av.coachClass}
                  type="button"
                  disabled={av.availableSeats < passengers}
                  onClick={() =>
                    navigate(
                      `/passenger/trains/${t.scheduleId}?from=${fromCode}&to=${toCode}&date=${travelDate}&passengers=${passengers}&class=${av.coachClass}`
                    )
                  }
                  className="btn btn-secondary"
                  style={{ textAlign: 'left', padding: '10px 14px', minWidth: 130 }}
                >
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 700 }}>{av.coachClass}</div>
                  <div style={{ fontSize: 15, fontWeight: 800 }}>₹{t.fares[av.coachClass]}</div>
                  <div style={{ fontSize: 11.5, color: av.availableSeats >= passengers ? '#8fd19e' : '#fca5a5' }}>
                    {av.availableSeats} seats left
                  </div>
                </button>
              ))}
              <button
                type="button"
                onClick={() =>
                  navigate(
                    `/passenger/trains/${t.scheduleId}?from=${fromCode}&to=${toCode}&date=${travelDate}&passengers=${passengers}&class=STANDARD`
                  )
                }
                className="btn btn-primary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <span>Select Seats</span>
                <ArrowRight size={15} />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
