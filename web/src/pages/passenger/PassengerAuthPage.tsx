import { AlertCircle, ArrowLeft, Lock, Mail, UserCheck, UserPlus } from 'lucide-react';
import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BrandLogo } from '../../components/BrandLogo';
import { usePassenger } from '../../context/PassengerContext';

export const PassengerAuthPage: React.FC = () => {
  const navigate = useNavigate();
  const { signIn, register, signInGuest } = usePassenger();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        await signIn(email.trim(), password);
      } else {
        await register({
          email: email.trim(),
          password,
          fullName: fullName.trim(),
          ...(phone.trim() ? { phone: phone.trim() } : {}),
        });
      }
      navigate('/passenger');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleGuest = async () => {
    setError(null);
    setLoading(true);
    try {
      await signInGuest('Guest Traveler');
      navigate('/passenger');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const fillDemoPassenger = () => {
    setMode('login');
    setEmail('aarav.mehta@mahsr-demo.in');
    setPassword('DemoPass@2026');
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-primary)', display: 'grid', placeItems: 'center', padding: 20 }}>
      <div style={{ width: '100%', maxWidth: 440, background: 'var(--bg-secondary)', border: '1px solid var(--border-subtle)', borderRadius: 16, padding: 28 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <Link to="/" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)', textDecoration: 'none', fontSize: 13 }}>
            <ArrowLeft size={15} /> Back to Home
          </Link>
          <BrandLogo size={32} wordmarkSize={15} />
        </div>

        <h1 style={{ fontSize: 22, fontWeight: 800, marginBottom: 6 }}>
          {mode === 'login' ? 'Passenger Sign In' : 'Create Passenger Account'}
        </h1>
        <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginBottom: 20 }}>
          Plan high-speed journeys, select seats, and access your digital QR ticket wallet.
        </p>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 18 }}>
          <button
            type="button"
            className={`btn ${mode === 'login' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => { setMode('login'); setError(null); }}
          >
            Sign In
          </button>
          <button
            type="button"
            className={`btn ${mode === 'register' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => { setMode('register'); setError(null); }}
          >
            Register
          </button>
        </div>

        {error && (
          <div style={{ background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.35)', color: '#fca5a5', borderRadius: 10, padding: '10px 12px', fontSize: 13, marginBottom: 16, display: 'flex', gap: 8, alignItems: 'center' }}>
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {mode === 'register' && (
            <>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
                <span>Full Name</span>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Aarav Mehta"
                  className="ops-input"
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
                <span>Phone (Optional)</span>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98201 44510"
                  className="ops-input"
                />
              </label>
            </>
          )}

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
            <span>Email Address</span>
            <div style={{ position: 'relative' }}>
              <Mail size={15} style={{ position: 'absolute', left: 12, top: 12, color: 'var(--text-secondary)' }} />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="passenger@example.in"
                className="ops-input"
                style={{ paddingLeft: 36, width: '100%', boxSizing: 'border-box' }}
              />
            </div>
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
            <span>Password</span>
            <div style={{ position: 'relative' }}>
              <Lock size={15} style={{ position: 'absolute', left: 12, top: 12, color: 'var(--text-secondary)' }} />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="ops-input"
                style={{ paddingLeft: 36, width: '100%', boxSizing: 'border-box' }}
              />
            </div>
          </label>

          <button type="submit" disabled={loading} className="btn btn-primary" style={{ width: '100%', marginTop: 4, display: 'inline-flex', justifyContent: 'center', alignItems: 'center', gap: 8 }}>
            {mode === 'login' ? <UserCheck size={16} /> : <UserPlus size={16} />}
            <span>{loading ? 'Please wait…' : mode === 'login' ? 'Sign In to Passenger Portal' : 'Create Account'}</span>
          </button>
        </form>

        <div style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button type="button" disabled={loading} onClick={handleGuest} className="btn btn-secondary" style={{ width: '100%' }}>
            Continue as Guest Traveler
          </button>
          <button type="button" onClick={fillDemoPassenger} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', fontSize: 12, cursor: 'pointer', textDecoration: 'underline' }}>
            Use Demo Passenger Account (aarav.mehta@mahsr-demo.in)
          </button>
        </div>
      </div>
    </div>
  );
};
