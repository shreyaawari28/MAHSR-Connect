import { AlertCircle, ArrowLeft, Lock, ShieldAlert } from 'lucide-react';
import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BrandLogo } from '../components/BrandLogo';
import { useOperations } from '../context/OperationsContext';

export const LoginPage: React.FC = () => {
  const location = useLocation();
  const initialEmail =
    typeof (location.state as { email?: unknown } | null)?.email === 'string'
      ? ((location.state as { email: string }).email ?? '')
      : '';
  const { signIn, accessDenied, user, signOut } = useOperations();
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError('Enter your operator email and password.');
      return;
    }
    setLoading(true);
    try {
      await signIn(email.trim(), password);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  if (accessDenied && user) {
    return (
      <div
        style={{
          minHeight: '100vh',
          background: 'var(--bg-primary)',
          display: 'grid',
          placeItems: 'center',
          padding: 24,
        }}
      >
        <div style={{ maxWidth: 440, width: '100%', textAlign: 'center' }}>
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 20 }}>
            <BrandLogo size={42} wordmarkSize={19} />
          </div>
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: '50%',
              background: 'var(--status-cancelled-bg)',
              color: 'var(--status-cancelled)',
              border: '1px solid var(--status-cancelled-border)',
              display: 'grid',
              placeItems: 'center',
              margin: '0 auto 14px',
            }}
          >
            <ShieldAlert size={24} />
          </div>
          <h1 style={{ fontSize: 24, fontWeight: 700, marginBottom: 10 }}>Access Denied</h1>
          <p style={{ fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.6, marginBottom: 22 }}>
            Signed in as <strong style={{ color: 'var(--text-primary)' }}>{user.email || user.fullName}</strong> ({user.role}). Access to the PRAVAHA Operations Control Centre requires an authorized administrator account.
          </p>
          <button type="button" className="btn btn-primary btn-pill" style={{ width: '100%' }} onClick={signOut}>
            Sign Out & Switch Account
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="login-shell">
      {/* Left Brand Showcase (no dark photo, no engineering jargon, no stat cards) */}
      <aside className="login-brand-side" aria-label="PRAVAHA Operations Identity">
        <svg
          className="login-brand-backdrop"
          viewBox="0 0 720 900"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="loginMintCyan" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#0F2A1D" stopOpacity="0.85" />
              <stop offset="55%" stopColor="#375534" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#561C24" stopOpacity="0.55" />
            </linearGradient>
            <linearGradient id="loginAccentLine" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#6B9071" />
              <stop offset="55%" stopColor="#375534" />
              <stop offset="100%" stopColor="#6D2932" />
            </linearGradient>
          </defs>
          <path
            d="M 0 640 C 190 580, 410 470, 720 220 L 720 900 L 0 900 Z"
            fill="url(#loginMintCyan)"
          />
          <rect x="48" y="210" width="96" height="4" rx="2" fill="url(#loginAccentLine)" />
        </svg>

        <div className="login-brand-content">
          <Link to="/" aria-label="Return to PRAVAHA home page">
            <BrandLogo size={42} wordmarkSize={20} />
          </Link>
        </div>

        <div className="login-brand-content" style={{ marginTop: 'auto', marginBottom: 'auto' }}>
          <div className="corridor-eyebrow">
            <span className="corridor-eyebrow-bar" />
            Mumbai–Ahmedabad High-Speed Rail
          </div>
          <h1 style={{ fontSize: 'clamp(30px, 3vw, 42px)', fontWeight: 800, marginTop: 14, lineHeight: 1.12 }}>
            PRAVAHA Operations Control
          </h1>
          <p style={{ fontSize: 15.5, color: 'var(--text-secondary)', lineHeight: 1.6, marginTop: 14 }}>
            Manage train schedules, station platforms, passenger boarding passes, and live corridor telemetry from one unified portal.
          </p>
        </div>

        <div className="login-brand-content" style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
          Passenger App • Operations Portal
        </div>
      </aside>

      {/* Right Clean Authentication Form */}
      <main className="login-form-side">
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Link to="/" className="btn btn-secondary btn-sm btn-pill">
            <ArrowLeft size={14} /> Back to Home
          </Link>
        </div>

        <div className="login-form-box">
          <h2 style={{ fontSize: 28, fontWeight: 800 }}>Operator Sign In</h2>
          <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 6, marginBottom: 28 }}>
            Sign in with your authorized PRAVAHA operations credentials.
          </p>

          <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div>
              <label htmlFor="ops-email" className="field-label">
                Operator Email
              </label>
              <input
                id="ops-email"
                type="email"
                className="input"
                placeholder="operator@mahsr-corridor.in"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="username"
              />
            </div>

            <div>
              <label htmlFor="ops-password" className="field-label">
                Password
              </label>
              <input
                id="ops-password"
                type="password"
                className="input"
                placeholder="Enter operator password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
              />
            </div>

            {error ? (
              <div
                role="alert"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '10px 12px',
                  borderRadius: 8,
                  background: 'var(--status-cancelled-bg)',
                  border: '1px solid var(--status-cancelled-border)',
                  color: 'var(--status-cancelled)',
                  fontSize: 13,
                }}
              >
                <AlertCircle size={16} />
                <span>{error}</span>
              </div>
            ) : null}

            <button type="submit" className="btn btn-primary btn-pill" disabled={loading} style={{ width: '100%', marginTop: 6 }}>
              <Lock size={15} />
              <span>{loading ? 'Authenticating…' : 'Sign In to Control Center'}</span>
            </button>
          </form>

          <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 22, lineHeight: 1.5 }}>
            Access is restricted to authorized railway operations personnel.
          </p>
        </div>

        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          PRAVAHA Control Centre
        </div>
      </main>
    </div>
  );
};
