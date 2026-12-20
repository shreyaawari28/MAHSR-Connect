import {
  Activity,
  BarChart3,
  Bell,
  ChevronLeft,
  ChevronRight,
  Cpu,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  MonitorCheck,
  QrCode,
  Radio,
  Settings,
  ShieldAlert,
  Split,
  Ticket,
  TrainFront,
  WifiOff,
  X,
} from 'lucide-react';
import React, { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useOperations } from '../context/OperationsContext';
import { BrandLogo } from './BrandLogo';

interface NavGroup {
  label: string;
  items: Array<{
    to: string;
    label: string;
    icon: React.ComponentType<{ size?: number; style?: React.CSSProperties }>;
    end?: boolean;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'COMMAND CENTRE',
    items: [
      { to: '/overview', label: 'Overview Dashboard', icon: LayoutDashboard, end: true },
      { to: '/monitor', label: 'Live Operations', icon: MonitorCheck },
    ],
  },
  {
    label: 'RAILWAY OPERATIONS',
    items: [
      { to: '/trains', label: 'Train Management', icon: TrainFront },
      { to: '/tracking', label: 'Live Train Tracking', icon: Radio },
      { to: '/platforms', label: 'Station & Platforms', icon: Split },
    ],
  },
  {
    label: 'PASSENGER SERVICES',
    items: [
      { to: '/bookings', label: 'Passenger Bookings', icon: Ticket },
      { to: '/scanner', label: 'Gate & QR Scanner', icon: QrCode },
      { to: '/announcements', label: 'Alerts & Announcements', icon: Megaphone },
    ],
  },
  {
    label: 'ANALYTICS',
    items: [
      { to: '/reports', label: 'Operations Reports', icon: BarChart3 },
      { to: '/events', label: 'Events & Audit', icon: Activity },
    ],
  },
  {
    label: 'ADMINISTRATION',
    items: [
      { to: '/settings', label: 'System Settings', icon: Settings },
    ],
  },
];

const ROUTE_TITLES: Record<string, { title: string; subtitle: string; crumb: string }> = {
  '/overview': {
    title: 'Overview Dashboard',
    subtitle: 'Real-time MAHSR Corridor Telemetry & KPIs',
    crumb: 'Command Centre / Overview Dashboard',
  },
  '/monitor': {
    title: 'Live Operations',
    subtitle: 'Active Services, Boarding Progress & Corridor Telemetry',
    crumb: 'Command Centre / Live Operations',
  },
  '/trains': {
    title: 'Train Management',
    subtitle: 'Scheduled Bullet Train Fleet & Timetables',
    crumb: 'Railway Operations / Train Management',
  },
  '/tracking': {
    title: 'Live Train Tracking',
    subtitle: 'Illustrative 12-Station Schematic Corridor Monitor',
    crumb: 'Railway Operations / Live Train Tracking',
  },
  '/platforms': {
    title: 'Station & Platforms',
    subtitle: 'Authoritative Station Platform & Gate Control',
    crumb: 'Railway Operations / Station & Platforms',
  },
  '/bookings': {
    title: 'Passenger Bookings',
    subtitle: 'Booking Registry & Journey Lifecycle Status',
    crumb: 'Passenger Services / Passenger Bookings',
  },
  '/scanner': {
    title: 'Gate & QR Scanner',
    subtitle: 'Cryptographic Boarding Validation Terminal',
    crumb: 'Passenger Services / Gate & QR Scanner',
  },
  '/announcements': {
    title: 'Alerts & Announcements',
    subtitle: 'Targeted Passenger Communications',
    crumb: 'Passenger Services / Alerts & Announcements',
  },
  '/reports': {
    title: 'Operations Reports',
    subtitle: 'Adherence, Platform Utilization & Booking Analytics',
    crumb: 'Analytics / Operations Reports',
  },
  '/events': {
    title: 'Events & Audit',
    subtitle: 'Persisted System & Operator Audit Trail',
    crumb: 'Analytics / Events & Audit',
  },
  '/settings': {
    title: 'System Settings',
    subtitle: 'Operator Access, Sync Diagnostics & Corridor Info',
    crumb: 'Administration / System Settings',
  },
  '/simulator': {
    title: 'Simulation Centre',
    subtitle: 'Centralized Backend Train Simulation, Clock Control & Scenario Engine',
    crumb: 'Simulation Centre',
  },
};

export const ShellLayout: React.FC = () => {
  const {
    user,
    isWsConnected,
    lastUpdateAt,
    isStale,
    toasts,
    dismissToast,
    recentLiveEvents,
    signOut,
  } = useOperations();

  const [collapsed, setCollapsed] = useState(
    () => typeof window !== 'undefined' && window.innerWidth <= 820
  );
  const [notifOpen, setNotifOpen] = useState(false);
  const location = useLocation();

  const isAdmin = user?.role === 'OPERATIONS_ADMIN';
  const parts = location.pathname.split('/').filter(Boolean);
  const baseRoute = '/' + (parts[0] || '');
  const meta = ROUTE_TITLES[baseRoute] ?? {
    title: 'Train Operations Detail',
    subtitle: 'PRAVAHA Operations Control Centre',
    crumb: 'Railway Operations / Train Detail',
  };
  const breadcrumbText =
    baseRoute === '/trains' && parts[1]
      ? `PRAVAHA / Railway Operations / Train Management / Schedule #${parts[1]}`
      : `PRAVAHA / ${meta.crumb}`;

  const handleNavClick = () => {
    if (typeof window !== 'undefined' && window.innerWidth <= 820) {
      setCollapsed(true);
    }
  };

  return (
    <div className="ops-shell">
      {!collapsed ? (
        <div
          className="ops-sidebar-backdrop"
          onClick={() => setCollapsed(true)}
          aria-hidden="true"
        />
      ) : null}

      <aside className={`ops-sidebar ${collapsed ? 'collapsed' : ''}`}>
        <div className="ops-sidebar-header">
          <BrandLogo
            size={collapsed ? 34 : 38}
            showWordmark={!collapsed}
            wordmarkSize={16}
            subtitle={collapsed ? undefined : 'MAHSR Control'}
          />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            style={{ padding: 6 }}
          >
            {collapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
          </button>
        </div>

        <nav className="ops-nav" aria-label="Operations Modules">
          {NAV_GROUPS.map((group, idx) => (
            <div key={group.label} className="ops-nav-group">
              {collapsed ? (
                idx > 0 ? <div className="ops-nav-group-divider" /> : null
              ) : (
                <div className="ops-nav-group-label">{group.label}</div>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={handleNavClick}
                    className={({ isActive }) => `ops-nav-item ${isActive ? 'active' : ''}`}
                    title={collapsed ? item.label : undefined}
                  >
                    <Icon size={18} style={{ flexShrink: 0 }} />
                    {!collapsed ? <span>{item.label}</span> : null}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>

        {isAdmin ? (
          <div className="ops-sim-footer">
            {!collapsed ? (
              <div className="ops-nav-group-label" style={{ paddingLeft: 10, paddingBottom: 6 }}>
                ENVIRONMENT CONTROL
              </div>
            ) : null}
            <NavLink
              to="/simulator"
              onClick={handleNavClick}
              className={({ isActive }) =>
                `ops-nav-item ops-sim-nav-item ${isActive ? 'active' : ''}`
              }
              title={collapsed ? 'Simulation Centre' : undefined}
            >
              <Cpu size={18} style={{ flexShrink: 0 }} />
              {!collapsed ? <span>Simulation Centre</span> : null}
            </NavLink>
          </div>
        ) : null}

        <div className="ops-user-footer">
          {!collapsed ? (
            <div style={{ fontSize: 12, color: '#AEC3B0', marginBottom: 10 }}>
              Signed in as <strong style={{ color: '#E3EED4' }}>{user?.fullName}</strong>
              <div
                className="mono"
                style={{ fontSize: 10.5, color: '#6B9071', fontWeight: 700, marginTop: 2 }}
              >
                {user?.role}
              </div>
            </div>
          ) : null}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ width: '100%' }}
            onClick={signOut}
            title="Sign Out"
          >
            <LogOut size={15} />
            {!collapsed ? <span>Sign Out</span> : null}
          </button>
        </div>
      </aside>

      <div className="ops-main">
        <header className="ops-topbar">
          <div className="ops-topbar-left">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setCollapsed((c) => !c)}
              aria-label="Toggle navigation"
              style={{ padding: 6 }}
            >
              <Menu size={16} />
            </button>
            <div>
              <nav
                aria-label="Breadcrumb"
                style={{ fontSize: 11, color: '#AEC3B0', fontWeight: 600, letterSpacing: '0.03em' }}
              >
                {breadcrumbText.split(' / ').slice(0, -1).join(' / ')}
                {' / '}
                <span style={{ color: '#E3EED4', fontWeight: 700 }}>
                  {breadcrumbText.split(' / ').slice(-1)[0]}
                </span>
              </nav>
              <div className="ops-page-title">
                {meta.title.includes(' ') ? (
                  <>
                    {meta.title.split(' ').slice(0, -1).join(' ')}{' '}
                    <span className="editorial-accent">{meta.title.split(' ').slice(-1)[0]}</span>
                  </>
                ) : (
                  meta.title
                )}
              </div>
              <div className="ops-page-subtitle">{meta.subtitle}</div>
            </div>
          </div>

          <div className="ops-topbar-right">
            <span
              className="sim-env-pill"
              title="MAHSR train positions, schedules, and clocks run in a centralized simulated environment."
            >
              <FlaskConical size={12} color="#6B9071" />
              Simulated Env
            </span>

            {isStale ? (
              <span
                className="status-pill"
                style={{
                  color: '#F0BC82',
                  background: 'rgba(201, 130, 58, 0.18)',
                  border: '1px solid rgba(201, 130, 58, 0.55)',
                }}
              >
                <ShieldAlert size={13} />
                Stale Sync — Retrying
              </span>
            ) : null}

            <span
              className="status-pill"
              style={{
                color: isWsConnected ? '#E3EED4' : '#F0BC82',
                background: isWsConnected ? 'rgba(15, 42, 29, 0.72)' : 'rgba(201, 130, 58, 0.16)',
                border: `1px solid ${isWsConnected ? 'rgba(107, 144, 113, 0.35)' : 'rgba(201, 130, 58, 0.45)'}`,
                padding: '5px 12px',
              }}
              title={lastUpdateAt ? `Last update: ${new Date(lastUpdateAt).toLocaleTimeString()}` : ''}
            >
              {isWsConnected ? <span className="ws-pulse-dot" /> : <WifiOff size={13} />}
              {isWsConnected ? 'WS Live' : 'Polling Fallback'}
            </span>

            {lastUpdateAt ? (
              <span className="mono" style={{ fontSize: 11.5, color: '#AEC3B0' }}>
                {new Date(lastUpdateAt).toLocaleTimeString()}
              </span>
            ) : null}

            <div style={{ position: 'relative' }}>
              <button
                type="button"
                className="btn btn-sm"
                style={{
                  borderRadius: 999,
                  background: 'rgba(18, 22, 20, 0.85)',
                  border: '1px solid rgba(174, 195, 176, 0.22)',
                  color: '#E3EED4',
                  padding: '6px 12px',
                }}
                onClick={() => setNotifOpen((o) => !o)}
                aria-label="Live Operational Feed"
              >
                <Bell size={14} color="#AEC3B0" />
                <span className="mono" style={{ fontSize: 12 }}>{recentLiveEvents.length}</span>
              </button>

              {notifOpen ? (
                <div
                  className="card card-elevated"
                  style={{
                    position: 'absolute',
                    right: 0,
                    top: 42,
                    width: 340,
                    maxHeight: 360,
                    overflowY: 'auto',
                    zIndex: 50,
                  }}
                >
                  <div className="card-header" style={{ marginBottom: 8 }}>
                    <span className="card-title">Live WebSocket Feed</span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setNotifOpen(false)}
                      style={{ padding: 4 }}
                      aria-label="Close feed"
                    >
                      <X size={14} />
                    </button>
                  </div>
                  {recentLiveEvents.length === 0 ? (
                    <p style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                      Listening for live train, platform, and boarding events…
                    </p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {recentLiveEvents.slice(0, 10).map((ev, idx) => (
                        <div
                          key={`${ev.eventType}-${ev.timestamp}-${idx}`}
                          className="sub-surface"
                          style={{ padding: 8, fontSize: 12 }}
                        >
                          <div style={{ fontWeight: 700, color: 'var(--primary)' }}>{ev.eventType}</div>
                          <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
                            {ev.scheduleId ? `Schedule #${ev.scheduleId} • ` : ''}
                            {new Date(ev.timestamp).toLocaleTimeString()}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          </div>
        </header>

        <main className="ops-content">
          <Outlet />
        </main>
      </div>

      {/* Toast Stack */}
      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => {
          const borderColor =
            t.variant === 'error'
              ? 'var(--status-cancelled)'
              : t.variant === 'warning'
              ? 'var(--status-delayed)'
              : t.variant === 'info'
              ? 'var(--status-boarding)'
              : 'var(--status-ontime)';
          return (
            <div key={t.id} className="toast-item" style={{ borderLeftColor: borderColor }}>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>{t.title}</div>
                {t.description ? (
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 3 }}>
                    {t.description}
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
                aria-label="Dismiss notification"
              >
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
