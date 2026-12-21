import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Bell, Compass, QrCode, Search, Ticket } from 'lucide-react';
import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { usePassenger } from '../../context/PassengerContext';
import { passengerApi } from '../../services/passengerApi';

export const PassengerDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, stations } = usePassenger();
  const [fromCode, setFromCode] = useState('MUM');
  const [toCode, setToCode] = useState('SBR');
  const [travelDate, setTravelDate] = useState(() => new Date().toISOString().slice(0, 10));

  const bookingsQuery = useQuery({
    queryKey: ['passenger', 'bookings'],
    queryFn: () => passengerApi.listBookings(),
  });

  const notifsQuery = useQuery({
    queryKey: ['passenger', 'notifications'],
    queryFn: () => passengerApi.getNotifications(),
  });

  const activeBookings = (bookingsQuery.data?.bookings ?? []).filter(
    (b) => b.journeyState !== 'CANCELLED' && b.journeyState !== 'COMPLETED'
  );
  const nextBooking = activeBookings[0] ?? null;

  const handleQuickSearch = (e: React.FormEvent) => {
    e.preventDefault();
    navigate(`/passenger/search?from=${fromCode}&to=${toCode}&date=${travelDate}&passengers=1`);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <section style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#8fd19e', fontWeight: 700 }}>
            MAHSR High-Speed Corridor
          </div>
          <h1 style={{ fontSize: 28, fontWeight: 800, margin: '4px 0 0' }}>
            Welcome, {user?.fullName || 'Traveler'}
          </h1>
        </div>
        <Link to="/passenger/notifications" className="btn btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, textDecoration: 'none' }}>
          <Bell size={16} />
          <span>Alerts ({notifsQuery.data?.unreadCount ?? 0})</span>
        </Link>
      </section>

      {nextBooking && (
        <section
          style={{
            background: 'linear-gradient(135deg, rgba(15, 42, 29, 0.9), rgba(20, 30, 48, 0.95))',
            border: '1px solid rgba(107, 144, 113, 0.45)',
            borderRadius: 14,
            padding: 20,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 16,
          }}
        >
          <div>
            <div style={{ fontSize: 12, color: '#8fd19e', fontWeight: 700 }}>ACTIVE JOURNEY • {nextBooking.bookingRef}</div>
            <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>
              {nextBooking.origin.code} → {nextBooking.destination.code}
            </div>
            <div style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 4 }}>
              Train {nextBooking.trainNumber} {nextBooking.trainName} • {nextBooking.travelDate} • Platform {nextBooking.assignedPlatform} ({nextBooking.boardingGate})
            </div>
            <div style={{ fontSize: 12.5, color: '#cbd5e1', marginTop: 6 }}>
              Status: <strong>{nextBooking.journeyState}</strong> • Seats: {nextBooking.passengers.map((p) => `${p.coachCode}-${p.seatNumber}`).join(', ')}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Link to={`/passenger/tickets/${nextBooking.id}`} className="btn btn-primary" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <QrCode size={16} /> View QR Ticket
            </Link>
            <Link to={`/passenger/journey/${nextBooking.id}`} className="btn btn-secondary" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Compass size={16} /> Track Live
            </Link>
          </div>
        </section>
      )}

      <section style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-subtle)', borderRadius: 14, padding: 20 }}>
        <h2 style={{ fontSize: 17, fontWeight: 700, marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Search size={18} /> Plan a High-Speed Journey
        </h2>
        <form onSubmit={handleQuickSearch} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, alignItems: 'end' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
            <span>From Station</span>
            <select value={fromCode} onChange={(e) => setFromCode(e.target.value)} className="ops-input">
              {stations.map((s) => (
                <option key={s.code} value={s.code}>{s.name} ({s.code})</option>
              ))}
            </select>
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
            <span>To Station</span>
            <select value={toCode} onChange={(e) => setToCode(e.target.value)} className="ops-input">
              {stations.map((s) => (
                <option key={s.code} value={s.code}>{s.name} ({s.code})</option>
              ))}
            </select>
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
            <span>Travel Date</span>
            <input type="date" value={travelDate} onChange={(e) => setTravelDate(e.target.value)} className="ops-input" />
          </label>
          <button type="submit" className="btn btn-primary" style={{ display: 'inline-flex', justifyContent: 'center', alignItems: 'center', gap: 6, height: 42 }}>
            <span>Search Trains</span>
            <ArrowRight size={16} />
          </button>
        </form>
      </section>

      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
        <Link to="/passenger/bookings" style={{ textDecoration: 'none', color: 'inherit', background: 'var(--bg-secondary)', border: '1px solid var(--border-subtle)', borderRadius: 12, padding: 18 }}>
          <Ticket size={20} style={{ color: '#8fd19e', marginBottom: 8 }} />
          <div style={{ fontWeight: 700, fontSize: 15 }}>Digital Ticket Wallet</div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
            {bookingsQuery.data?.bookings.length ?? 0} total bookings • View signed QR passes & cancel eligible trips
          </div>
        </Link>
        <Link to="/passenger/profile" style={{ textDecoration: 'none', color: 'inherit', background: 'var(--bg-secondary)', border: '1px solid var(--border-subtle)', borderRadius: 12, padding: 18 }}>
          <Compass size={20} style={{ color: '#8fd19e', marginBottom: 8 }} />
          <div style={{ fontWeight: 700, fontSize: 15 }}>Accessibility & Language</div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
            Configure wheelchair assistance, step-free routing, and preferred language
          </div>
        </Link>
      </section>
    </div>
  );
};
