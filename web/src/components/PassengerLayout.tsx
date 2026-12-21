import {
  Bell,
  Home,
  LogOut,
  Menu,
  Search,
  Ticket,
  User,
  X,
} from 'lucide-react';
import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { BrandLogo } from './BrandLogo';
import { usePassenger } from '../context/PassengerContext';

const NAV_ITEMS = [
  { to: '/passenger', label: 'Home', icon: Home, end: true },
  { to: '/passenger/search', label: 'Book Train', icon: Search, end: false },
  { to: '/passenger/bookings', label: 'My Tickets', icon: Ticket, end: false },
  { to: '/passenger/notifications', label: 'Alerts', icon: Bell, end: false },
  { to: '/passenger/profile', label: 'Profile', icon: User, end: false },
] as const;

export const PassengerLayout: React.FC = () => {
  const { user, signOut, isWsConnected, toasts, dismissToast } = usePassenger();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleLogout = () => {
    signOut();
    navigate('/passenger/login');
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-primary)', color: 'var(--text-primary)', display: 'flex', flexDirection: 'column' }}>
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 40,
          background: 'rgba(15, 23, 42, 0.92)',
          backdropFilter: 'blur(12px)',
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        <div
          style={{
            maxWidth: 1200,
            margin: '0 auto',
            padding: '12px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <Link to="/" style={{ textDecoration: 'none' }} aria-label="PRAVAHA Home">
              <BrandLogo size={32} wordmarkSize={16} />
            </Link>
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
                padding: '3px 8px',
                borderRadius: 999,
                background: 'rgba(107, 144, 113, 0.18)',
                color: '#8fd19e',
                border: '1px solid rgba(107, 144, 113, 0.35)',
              }}
            >
              Passenger Portal
            </span>
          </div>

          <nav
            aria-label="Passenger navigation"
            className="passenger-desktop-nav"
            style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}
          >
            {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                style={({ isActive }) => ({
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '7px 12px',
                  borderRadius: 8,
                  fontSize: 13.5,
                  fontWeight: 600,
                  textDecoration: 'none',
                  color: isActive ? '#ffffff' : 'var(--text-secondary)',
                  background: isActive ? 'rgba(107, 144, 113, 0.25)' : 'transparent',
                  border: isActive ? '1px solid rgba(107, 144, 113, 0.45)' : '1px solid transparent',
                })}
              >
                <Icon size={15} />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              title={isWsConnected ? 'Live updates connected' : 'Reconnecting live updates'}
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: isWsConnected ? '#34d399' : '#f59e0b',
                display: 'inline-block',
              }}
            />
            {user && (
              <span style={{ fontSize: 13, color: 'var(--text-secondary)', maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {user.fullName}
              </span>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="btn btn-secondary"
              style={{ padding: '6px 10px', fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <LogOut size={14} />
              <span className="hide-xs">Sign Out</span>
            </button>
            <button
              type="button"
              aria-label="Toggle menu"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="btn btn-secondary passenger-mobile-toggle"
              style={{ padding: '6px 8px', display: 'none' }}
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div style={{ padding: '8px 20px 14px', borderTop: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                onClick={() => setMobileMenuOpen(false)}
                style={({ isActive }) => ({
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '9px 12px',
                  borderRadius: 8,
                  textDecoration: 'none',
                  fontSize: 14,
                  fontWeight: 600,
                  color: isActive ? '#fff' : 'var(--text-secondary)',
                  background: isActive ? 'rgba(107, 144, 113, 0.25)' : 'transparent',
                })}
              >
                <Icon size={16} />
                <span>{label}</span>
              </NavLink>
            ))}
          </div>
        )}
      </header>

      <main style={{ flex: 1, width: '100%', maxWidth: 1200, margin: '0 auto', padding: '24px 16px 48px', boxSizing: 'border-box' }}>
        <Outlet />
      </main>

      {toasts.length > 0 && (
        <div style={{ position: 'fixed', bottom: 20, right: 20, zIndex: 60, display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 340 }}>
          {toasts.map((t) => (
            <div
              key={t.id}
              style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-strong)',
                borderRadius: 10,
                padding: '12px 14px',
                boxShadow: '0 10px 30px rgba(0,0,0,0.4)',
                display: 'flex',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>{t.title}</div>
                {t.description && (
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 3 }}>{t.description}</div>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
