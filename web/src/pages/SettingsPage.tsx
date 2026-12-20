import {
  Bell,
  Database,
  Info,
  LogOut,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import React, { useState } from 'react';
import { StatusPill } from '../components/StatusPill';
import { ENV } from '../config/env';
import { PREF_TOAST_ALERTS_KEY, useOperations } from '../context/OperationsContext';

export const SettingsPage: React.FC = () => {
  const { user, isWsConnected, lastUpdateAt, stations, signOut, pushToast } = useOperations();
  const [liveToastAlerts, setLiveToastAlerts] = useState<boolean>(() => {
    try {
      return localStorage.getItem(PREF_TOAST_ALERTS_KEY) !== 'false';
    } catch {
      return true;
    }
  });

  const handleToggleAlerts = () => {
    const next = !liveToastAlerts;
    setLiveToastAlerts(next);
    try {
      localStorage.setItem(PREF_TOAST_ALERTS_KEY, String(next));
    } catch {
      // ignore storage failure
    }
    pushToast(
      {
        title: 'Preference Updated',
        description: `Operator toast notifications ${next ? 'enabled' : 'muted'} for this browser.`,
        variant: 'info',
      },
      { force: true }
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="grid-2">
        <div className="card card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="card-header" style={{ marginBottom: 0 }}>
            <span className="card-title">Operator Profile & Role Access</span>
            <StatusPill label={user?.role || 'UNKNOWN'} tone="accent" />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13.5 }}>
            <div>
              <strong>Full Name:</strong> {user?.fullName}
            </div>
            <div>
              <strong>Email:</strong> <span className="mono">{user?.email || '—'}</span>
            </div>
            <div>
              <strong>User ID:</strong> <span className="mono" style={{ fontSize: 12 }}>{user?.id}</span>
            </div>
            <div>
              <strong>Access Control:</strong> Backend-enforced{' '}
              <code className="mono" style={{ color: 'var(--accent)' }}>OPERATIONS_ADMIN</code> role required on all{' '}
              <code className="mono">/api/operations/*</code> routes. Passenger accounts receive HTTP 403.
            </div>
          </div>

          <button type="button" className="btn btn-danger" onClick={signOut} style={{ marginTop: 8 }}>
            <LogOut size={15} /> Sign Out of Control Center
          </button>
        </div>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="card-header" style={{ marginBottom: 0 }}>
            <span className="card-title">System Configuration & Telemetry Health</span>
            {isWsConnected ? (
              <Wifi size={18} color="var(--status-ontime)" />
            ) : (
              <WifiOff size={18} color="var(--status-delayed)" />
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
            <div>
              <strong>REST API Base URL:</strong> <span className="mono">{ENV.apiBaseUrl}</span>
            </div>
            <div>
              <strong>WebSocket Endpoint:</strong> <span className="mono">{ENV.wsUrl}</span>
            </div>
            <div>
              <strong>Connection Status:</strong>{' '}
              <span style={{ color: isWsConnected ? 'var(--status-ontime)' : 'var(--status-delayed)' }}>
                {isWsConnected ? 'Connected (Room: operations)' : 'Disconnected (REST Fallback Active)'}
              </span>
            </div>
            <div>
              <strong>Last Event Sync:</strong>{' '}
              <span className="mono">{lastUpdateAt ? new Date(lastUpdateAt).toLocaleString() : 'Initial Fetch'}</span>
            </div>
            <div>
              <strong>Corridor Stations Loaded:</strong> <span className="mono">{stations.length} / 12</span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="card-header" style={{ marginBottom: 0 }}>
            <span className="card-title">Operator Notification Preferences</span>
            <Bell size={17} color="var(--accent)" />
          </div>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            Control live in-console toast alerts for real-time WebSocket operational dispatches and passenger announcement confirmations.
          </p>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: 12,
              borderRadius: 10,
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>Live Console Alert Toasts</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Browser-local setting (backend audit log remains always active)
              </div>
            </div>
            <button
              type="button"
              className={`btn btn-sm ${liveToastAlerts ? 'btn-primary' : 'btn-secondary'}`}
              onClick={handleToggleAlerts}
            >
              {liveToastAlerts ? 'Enabled' : 'Muted'}
            </button>
          </div>
        </div>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="card-header" style={{ marginBottom: 0 }}>
            <span className="card-title">Timetable Data & Application Info</span>
            <Database size={17} color="var(--accent)" />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
              <Info size={15} color="var(--accent)" style={{ marginTop: 2, flexShrink: 0 }} />
              <span>
                <strong>Timetable & Corridor Schema:</strong> Managed centrally through PostgreSQL migrations and{' '}
                <code className="mono">npm run db:seed</code> (12 NHSRCL stations, 8 corridor bullet trains). Interactive CSV upload is not exposed in the backend API.
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
              <ShieldCheck size={15} color="var(--accent)" style={{ marginTop: 2, flexShrink: 0 }} />
              <span>
                <strong>PRAVAHA Operations Portal:</strong> Shared PostgreSQL database, central train simulator, Socket.IO event bus, and HMAC-SHA256 QR validation synchronized with the PRAVAHA Passenger App on the MAHSR corridor.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
