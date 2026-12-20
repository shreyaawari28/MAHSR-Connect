import { Compass } from 'lucide-react';
import React from 'react';
import { useNavigate } from 'react-router-dom';

export const NotFoundPage: React.FC = () => {
  const navigate = useNavigate();

  return (
    <div className="card card-elevated" style={{ maxWidth: 520, margin: '48px auto', textAlign: 'center', padding: 32 }}>
      <div
        style={{
          width: 56,
          height: 56,
          borderRadius: '50%',
          background: 'var(--status-delayed-bg)',
          border: '1px solid var(--status-delayed-border)',
          color: 'var(--status-delayed)',
          display: 'grid',
          placeItems: 'center',
          margin: '0 auto 16px',
        }}
      >
        <Compass size={28} />
      </div>
      <div className="mono" style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 700, marginBottom: 6 }}>
        ERROR 404
      </div>
      <h2 style={{ fontSize: 20, fontWeight: 800, marginBottom: 8 }}>
        Operational Route Not Found
      </h2>
      <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginBottom: 20 }}>
        The requested Operations Control Center route does not exist. Select a module from the sidebar or return to the overview dashboard.
      </p>
      <button type="button" className="btn btn-primary" onClick={() => navigate('/')}>
        Return to Overview Dashboard
      </button>
    </div>
  );
};
