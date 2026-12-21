import { useQuery } from '@tanstack/react-query';
import { Compass, QrCode, Ticket } from 'lucide-react';
import React from 'react';
import { Link } from 'react-router-dom';
import { passengerApi } from '../../services/passengerApi';

export const PassengerBookingsPage: React.FC = () => {
  const bookingsQuery = useQuery({
    queryKey: ['passenger', 'bookings'],
    queryFn: () => passengerApi.listBookings(),
  });

  const bookings = bookingsQuery.data?.bookings ?? [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <h1 style={{ fontSize: 24, fontWeight: 800, margin: 0 }}>My Bookings & Ticket Wallet</h1>
        <Link to="/passenger/search" className="btn btn-primary" style={{ textDecoration: 'none' }}>
          Book Another Train
        </Link>
      </div>

      {bookingsQuery.isLoading && <div style={{ color: 'var(--text-secondary)' }}>Loading your bookings…</div>}

      {!bookingsQuery.isLoading && bookings.length === 0 && (
        <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-subtle)', borderRadius: 14, padding: 28, textAlign: 'center' }}>
          <Ticket size={32} style={{ color: 'var(--text-secondary)', marginBottom: 10 }} />
          <div style={{ fontWeight: 700, fontSize: 16 }}>No bookings yet</div>
          <div style={{ color: 'var(--text-secondary)', fontSize: 13.5, marginTop: 4 }}>
            Search for a high-speed train on the Mumbai–Ahmedabad corridor to book your first trip.
          </div>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {bookings.map((b) => (
          <div
            key={b.id}
            style={{
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 14,
              padding: 18,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 14,
            }}
          >
            <div>
              <div style={{ fontSize: 12, color: '#8fd19e', fontWeight: 700 }}>
                {b.bookingRef} • {b.journeyState} • {b.coachClass}
              </div>
              <div style={{ fontSize: 18, fontWeight: 800, marginTop: 3 }}>
                {b.origin.code} → {b.destination.code}
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
                Train {b.trainNumber} {b.trainName} • {b.travelDate} • Seats: {b.passengers.map((p) => `${p.coachCode}-${p.seatNumber}`).join(', ')}
              </div>
              <div style={{ fontSize: 13, marginTop: 4 }}>
                Total Fare: <strong>₹{b.totalFareInr}</strong> • Platform {b.assignedPlatform} ({b.boardingGate})
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Link to={`/passenger/tickets/${b.id}`} className="btn btn-primary" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <QrCode size={15} /> QR Ticket
              </Link>
              {b.journeyState !== 'CANCELLED' && (
                <Link to={`/passenger/journey/${b.id}`} className="btn btn-secondary" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Compass size={15} /> Track
                </Link>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
