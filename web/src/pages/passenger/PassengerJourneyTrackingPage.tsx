import { useQuery } from '@tanstack/react-query';
import { Activity, Clock, MapPin, Train } from 'lucide-react';
import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { passengerApi } from '../../services/passengerApi';

export const PassengerJourneyTrackingPage: React.FC = () => {
  const { bookingId } = useParams<{ bookingId: string }>();

  const bookingQuery = useQuery({
    queryKey: ['passenger', 'booking', bookingId],
    queryFn: () => passengerApi.getBooking(bookingId!),
    enabled: Boolean(bookingId),
    refetchInterval: 4000,
  });

  const booking = bookingQuery.data?.booking ?? null;

  const simQuery = useQuery({
    queryKey: ['passenger', 'sim', booking?.scheduleId, booking?.travelDate],
    queryFn: () => passengerApi.getSimulatorRun(booking!.scheduleId, booking!.travelDate, 'LIVE'),
    enabled: Boolean(booking),
    refetchInterval: 3000,
  });

  if (bookingQuery.isLoading) return <div>Loading live journey…</div>;
  if (!booking) return <div>Booking not found.</div>;

  const simState = (simQuery.data?.state ?? {}) as Record<string, unknown>;
  const progressRatio = Number(simState.progress_ratio ?? 0);
  const currentKm = Number(simState.current_km ?? 0);
  const currentSpeed = Number(simState.current_speed_kmh ?? 0);
  const phase = String(simState.phase ?? booking.simulation?.phase ?? 'SCHEDULED');
  const delayMin = Number(simState.delay_minutes ?? booking.simulation?.delayMinutes ?? 0);
  const currentStation = String(simState.current_station_code ?? booking.origin.code);
  const nextStation = String(simState.next_station_code ?? booking.destination.code);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ fontSize: 12, color: '#8fd19e', fontWeight: 700 }}>
            LIVE JOURNEY • {booking.bookingRef}
          </div>
          <h1 style={{ fontSize: 24, fontWeight: 800, margin: '4px 0 0' }}>
            Train {booking.trainNumber} {booking.trainName}
          </h1>
        </div>
        <Link to={`/passenger/tickets/${booking.id}`} className="btn btn-secondary" style={{ textDecoration: 'none' }}>
          View QR Ticket
        </Link>
      </div>

      <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-subtle)', borderRadius: 14, padding: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, fontSize: 13.5 }}>
          <span>Journey Progress ({Math.round(progressRatio * 100)}%)</span>
          <strong>{phase}</strong>
        </div>
        <div style={{ height: 10, borderRadius: 999, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
          <div style={{ width: `${Math.min(100, Math.round(progressRatio * 100))}%`, height: '100%', background: '#6B9071', transition: 'width 0.4s ease' }} />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 14, marginTop: 18 }}>
          <div style={{ padding: 12, borderRadius: 10, background: 'rgba(255,255,255,0.03)' }}>
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 5 }}>
              <Activity size={14} /> Passenger State
            </div>
            <div style={{ fontSize: 17, fontWeight: 800, marginTop: 4 }}>{booking.journeyState}</div>
          </div>
          <div style={{ padding: 12, borderRadius: 10, background: 'rgba(255,255,255,0.03)' }}>
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 5 }}>
              <Train size={14} /> Speed & Distance
            </div>
            <div style={{ fontSize: 17, fontWeight: 800, marginTop: 4 }}>{currentSpeed} km/h • {currentKm} km</div>
          </div>
          <div style={{ padding: 12, borderRadius: 10, background: 'rgba(255,255,255,0.03)' }}>
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 5 }}>
              <MapPin size={14} /> Station Transition
            </div>
            <div style={{ fontSize: 17, fontWeight: 800, marginTop: 4 }}>{currentStation} → {nextStation}</div>
          </div>
          <div style={{ padding: 12, borderRadius: 10, background: 'rgba(255,255,255,0.03)' }}>
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 5 }}>
              <Clock size={14} /> Platform & Delay
            </div>
            <div style={{ fontSize: 17, fontWeight: 800, marginTop: 4 }}>
              PF {booking.assignedPlatform} • {delayMin > 0 ? `+${delayMin}m delay` : 'On Time'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
