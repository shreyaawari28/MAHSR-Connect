import {
  ArrowLeft,
  ArrowUpRight,
  Compass,
  Globe,
  Lock,
  QrCode,
  ShieldAlert,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
// import { BrandLogo } from '../components/BrandLogo';
import { useOperations } from '../context/OperationsContext';

const WINDOW_STATIONS = [
  { id: 'overview', label: '01 Overview', short: 'Overview' },
  { id: 'signin', label: '02 Sign In', short: 'Sign In' },
  { id: 'capabilities', label: '03 Capabilities', short: 'Capabilities' },
  { id: 'launch', label: '04 Launch', short: 'Launch' },
] as const;

const CORRIDOR_NODES = ['MUM', 'VAP', 'SRT', 'BRC', 'SBR'] as const;

const PLATFORM_FEATURES = [
  {
    icon: QrCode,
    title: 'QR Ticketing',
    desc: 'Signed passes & gate scans',
  },
  {
    icon: Compass,
    title: 'Station Wayfinding',
    desc: 'Step-free terminal routing',
  },
  {
    icon: Globe,
    title: '3D Corridor Twin',
    desc: 'Live fleet digital twin',
  },
  {
    icon: ShieldAlert,
    title: 'Disruption Recovery',
    desc: 'Headway alerts & rebooking',
  },
] as const;

export const LandingPage: React.FC = () => {
  const navigate = useNavigate();
  const { signIn, token, user } = useOperations();
  // Temporarily disabled while testing full-screen train-window landing experience
  // const [parallax, setParallax] = useState({ x: 0, y: 0 });
  const [activeSlide, setActiveSlide] = useState(0);
  const [splashPhase, setSplashPhase] = useState<'show' | 'leaving' | 'done'>(() => {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return 'done';
    }
    return 'show';
  });

  // Slide 1: PNR / Ticket / Email live tracker bar
  const [journeyQuery, setJourneyQuery] = useState('');
  const [journeyHint, setJourneyHint] = useState<string | null>(null);
  const journeyInputRef = useRef<HTMLInputElement>(null);

  // Slide 2: Operations Portal Sign In card state
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const wheelLockUntilRef = useRef(0);
  const touchStartXRef = useRef<number | null>(null);

  const handleOpenPortal = () => {
    navigate(token && user ? '/overview' : '/login');
  };

  const handleJumpToSlide = useCallback((index: number) => {
    setActiveSlide(Math.max(0, Math.min(WINDOW_STATIONS.length - 1, index)));
  }, []);

  const stepSlide = useCallback((delta: number) => {
    setActiveSlide((prev) => Math.max(0, Math.min(WINDOW_STATIONS.length - 1, prev + delta)));
  }, []);

  useEffect(() => {
    if (splashPhase === 'done') return;
    const leaveTimer = window.setTimeout(() => setSplashPhase('leaving'), 850);
    const doneTimer = window.setTimeout(() => setSplashPhase('done'), 1450);
    return () => {
      window.clearTimeout(leaveTimer);
      window.clearTimeout(doneTimer);
    };
  }, [splashPhase]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepSlide(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepSlide(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stepSlide]);

  const handleWindowWheel = (e: React.WheelEvent<HTMLElement>) => {
    const primaryDelta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (Math.abs(primaryDelta) < 12) return;

    const now = Date.now();
    if (now < wheelLockUntilRef.current) return;
    wheelLockUntilRef.current = now + 460;

    stepSlide(primaryDelta > 0 ? 1 : -1);
  };

  const handleWindowTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleWindowTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    if (touchStartXRef.current === null) return;
    const endX = e.changedTouches[0]?.clientX;
    if (typeof endX !== 'number') return;
    const diff = touchStartXRef.current - endX;
    touchStartXRef.current = null;
    if (Math.abs(diff) < 38) return;
    stepSlide(diff > 0 ? 1 : -1);
  };

  const handleTrackJourney = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = journeyQuery.trim();
    if (!raw) {
      setJourneyHint('Enter a PNR, ticket ID, share token, or passenger email.');
      journeyInputRef.current?.focus();
      return;
    }
    setJourneyHint(null);

    const trackMatch = raw.match(/\/track\/([A-Za-z0-9_-]+)/);
    if (trackMatch?.[1]) {
      navigate(`/track/${encodeURIComponent(trackMatch[1])}`);
      return;
    }

    if (/^[a-f0-9]{24,64}$/i.test(raw)) {
      navigate(`/track/${encodeURIComponent(raw)}`);
      return;
    }

    if (token && user) {
      navigate(`/bookings?q=${encodeURIComponent(raw)}`);
    } else {
      navigate(`/login?q=${encodeURIComponent(raw)}`);
    }
  };

  const handleSlideAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (token && user) {
      navigate('/overview');
      return;
    }

    const email = authEmail.trim();
    if (!email && !authPassword) {
      navigate('/login');
      return;
    }

    if (!email || !authPassword) {
      setAuthError('Enter both operator email and password.');
      return;
    }

    setAuthLoading(true);
    try {
      await signIn(email, authPassword);
      navigate('/overview');
    } catch (err) {
      setAuthError((err as Error).message || 'Invalid credentials.');
    } finally {
      setAuthLoading(false);
    }
  };

  /*
  const handleHeroMouseMove = (e: React.MouseEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(-0.5, Math.min(0.5, (e.clientX - rect.left) / rect.width - 0.5));
    const ny = Math.max(-0.5, Math.min(0.5, (e.clientY - rect.top) / rect.height - 0.5));
    setParallax({
      x: Math.round(-nx * 20 * 10) / 10,
      y: Math.round(-ny * 20 * 10) / 10,
    });
  };

  const handleHeroMouseLeave = () => {
    setParallax({ x: 0, y: 0 });
  };
  */

  return (
    <div className="landing-shell" id="top">
      {/* Temporarily hidden top navbar so train cabin fills 100vh edge-to-edge
      <header className="landing-header">
        <div className="landing-header-inner">
          <BrandLogo size={38} wordmarkSize={20} subtitle="MAHSR CONTROL" italicWordmark />

          <div className="landing-header-actions">
            <button
              type="button"
              className="btn btn-primary btn-pill landing-cta-pill"
              style={{
                background: '#561C24',
                color: '#E8D8C4',
                borderColor: 'rgba(232, 216, 196, 0.25)',
              }}
              onClick={handleOpenPortal}
            >
              <span>Launch Operations Portal</span>
              <ArrowUpRight size={15} />
            </button>
          </div>
        </div>
      </header>
      */}

      <main>
        {/* Temporarily commented out separate hero section to test train-window as full-screen entry
        <section
          className="landing-hero-wrapper"
          aria-label="PRAVAHA Hero"
          onMouseMove={handleHeroMouseMove}
          onMouseLeave={handleHeroMouseLeave}
        >
          <div className="landing-ambient-layer" aria-hidden="true">
            <div className="ambient-blob ambient-blob-hero-pine" />
            <div className="ambient-blob ambient-blob-hero-burgundy" />
          </div>

          <div
            className="landing-hero-parallax"
            style={{
              transform: `translate3d(${parallax.x}px, ${parallax.y}px, 0)`,
            }}
            aria-hidden="true"
          >
            <img
              src="/hero-train.jpg"
              alt="PRAVAHA high-speed bullet train on viaduct"
              className="landing-hero-bg-img"
            />
          </div>

          <div className="landing-hero-vignette-vertical" aria-hidden="true" />

          <div className="landing-hero-streaks" aria-hidden="true">
            <span className="landing-hero-streak landing-hero-streak--sage" />
            <span className="landing-hero-streak landing-hero-streak--wine" />
            <span className="landing-hero-streak landing-hero-streak--sage-low" />
          </div>

          <div className="landing-hero-inner">
            <div className="landing-hero-copy">
              <div
                className="mono"
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  letterSpacing: '0.1em',
                  color: '#AEC3B0',
                  textTransform: 'uppercase',
                  marginBottom: 16,
                }}
              >
                PRAVAHA • MAHSR DIGITAL TWIN
              </div>

              <h1 className="landing-hero-title">
                Move at{' '}
                <span className="landing-editorial-italic">bullet</span>
                <br />
                speed across
                <br />
                India.
              </h1>

              <p className="landing-hero-desc">
                The real-time 3D digital twin &amp; unified command center for Mumbai–Ahmedabad High-Speed Rail.
              </p>

              <div className="landing-cta-row">
                <button
                  type="button"
                  className="btn btn-primary btn-pill landing-hero-btn-primary"
                  style={{
                    background: '#561C24',
                    color: '#E8D8C4',
                    borderColor: 'rgba(232, 216, 196, 0.25)',
                  }}
                  onClick={handleOpenPortal}
                >
                  <span>Enter Operations Portal</span>
                  <ArrowUpRight size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => handleJumpToSlide(2)}
                  className="btn btn-pill landing-hero-btn-outline"
                  style={{
                    background: 'rgba(15, 42, 29, 0.65)',
                    color: '#E3EED4',
                    border: '1px solid rgba(174, 195, 176, 0.3)',
                  }}
                >
                  Explore Features
                </button>
              </div>

              <div className="landing-tag-row">
                <span className="landing-tag-accent" />
                <span>508.2 KM CORRIDOR • 12 HIGH-SPEED STATIONS • LIVE TELEMETRY</span>
              </div>
            </div>
          </div>
        </section>
        */}

        <section
          className="landing-window-viewport"
          aria-label="PRAVAHA Train Window Experience"
          onWheel={handleWindowWheel}
          onTouchStart={handleWindowTouchStart}
          onTouchEnd={handleWindowTouchEnd}
        >
          {splashPhase !== 'done' ? (
            <div
              className={`landing-intro-splash${splashPhase === 'leaving' ? ' is-leaving' : ''}`}
              aria-hidden="true"
            >
              <div className="landing-intro-splash-inner">
                <span className="landing-intro-splash-word">Pravaha</span>
                <span className="landing-intro-splash-line" />
                <span className="landing-intro-splash-sub">MUMBAI – AHMEDABAD HIGH-SPEED RAIL</span>
              </div>
            </div>
          ) : null}

          <div className="landing-window-sticky">
            {/* Subtle dark carriage wall ambient backdrop for ultrawide screens */}
            <div className="landing-window-wall-ambient" aria-hidden="true" />

            {/* Uncropped 1:1 cabin stage locked to the 1560x1008 carriage geometry */}
            <div className="landing-window-stage">
              {/* Layer 0: Unzoomed golden sunset river, hills & skyline backdrop with gentle horizontal drift */}
              <div className="landing-window-scenery" aria-hidden="true">
                <img
                  src="/train-sunset-scenery.jpg"
                  alt=""
                  className="landing-window-scenery-img"
                  style={{
                    transform: `translate3d(${-activeSlide * 0.8}%, 0, 0)`,
                  }}
                />
                <div className="landing-window-scenery-tint" />
              </div>

              {/* Layer 1: Horizontal 4-slide track clipped inside the window glass */}
              <div className="landing-window-clip">
                <div
                  className="landing-window-track"
                  style={{
                    transform: `translate3d(${-activeSlide * 25}%, 0, 0)`,
                  }}
                >
                {/* SLIDE 1: Overview */}
                <div className="landing-window-slide" aria-label="PRAVAHA Overview">
                  <div className="landing-slide-content landing-slide-intro landing-glass-stage">
                    <div className="landing-pravaha-hero-lockup">
                      <span className="landing-pravaha-hero-name">PRAVAHA</span>
                      <span className="landing-pravaha-hero-sep" aria-hidden="true">&bull;</span>
                      <span className="landing-pravaha-hero-sub">MUMBAI–AHMEDABAD HIGH-SPEED RAIL</span>
                    </div>

                    <h2 className="landing-interior-title">
                      Experience High-Speed
                      <br />
                      <span className="landing-interior-italic">Connectivity</span> across India
                    </h2>

                    <p className="landing-interior-desc">
                      Step inside the future of Indian rail. A seamless 508.2 km corridor connecting Mumbai and Ahmedabad with instant biometric boarding, synchronized station navigation, and live digital twin tracking.
                    </p>

                    <div className="landing-interior-stats">
                      <span className="ws-pulse-dot" aria-hidden="true" />
                      <span>12 Stations &bull; 508.2 km &bull; 320 km/h Live Telemetry</span>
                    </div>

                    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => navigate('/passenger')}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                      >
                        <span>Passenger Portal</span>
                        <ArrowUpRight size={15} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={handleOpenPortal}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                      >
                        <span>Operations Portal</span>
                        <ArrowUpRight size={15} />
                      </button>
                    </div>

                    <form className="landing-interior-search" onSubmit={handleTrackJourney} noValidate>
                      <input
                        ref={journeyInputRef}
                        type="text"
                        className="landing-interior-input"
                        placeholder="Enter PNR, Ticket or Email"
                        aria-label="Enter PNR, Ticket or Email"
                        value={journeyQuery}
                        onChange={(e) => {
                          setJourneyQuery(e.target.value);
                          if (journeyHint) setJourneyHint(null);
                        }}
                      />
                      <button type="submit" className="landing-interior-submit">
                        <span>Track Live Journey</span>
                        <ArrowUpRight size={15} />
                      </button>
                    </form>

                    {journeyHint ? (
                      <div className="landing-interior-hint" role="status">
                        {journeyHint}
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* SLIDE 2: Operations Portal Sign In */}
                <div className="landing-window-slide" aria-label="Operations Sign In">
                  <div className="landing-slide-content">
                    <div className="landing-auth-card landing-glass-stage">
                      <div className="landing-auth-header">
                        <span className="landing-interior-badge" style={{ marginBottom: 8 }}>
                          PRAVAHA OPERATIONS CONTROL
                        </span>
                        <h3 className="landing-auth-heading">
                          Operator <span className="landing-interior-italic">Sign In</span>
                        </h3>
                        <p className="landing-auth-sub">
                          Sign in with your authorized PRAVAHA operations credentials.
                        </p>
                      </div>

                      <form onSubmit={(e) => void handleSlideAuthSubmit(e)} className="landing-auth-form">
                        <input
                          type="email"
                          className="landing-auth-input"
                          placeholder="operator@pravaha.in"
                          aria-label="Operator email"
                          value={authEmail}
                          onChange={(e) => setAuthEmail(e.target.value)}
                          autoComplete="username"
                        />
                        <input
                          type="password"
                          className="landing-auth-input"
                          placeholder="Password"
                          aria-label="Password"
                          value={authPassword}
                          onChange={(e) => setAuthPassword(e.target.value)}
                          autoComplete="current-password"
                        />

                        {authError ? (
                          <div className="landing-auth-error" role="alert">
                            {authError}
                          </div>
                        ) : null}

                        <button
                          type="submit"
                          className="landing-auth-submit"
                          disabled={authLoading}
                        >
                          <Lock size={14} />
                          <span>
                            {authLoading
                              ? 'Authenticating…'
                              : token && user
                                ? 'Open Operations Dashboard'
                                : 'Sign In to Control Centre'}
                          </span>
                          <ArrowUpRight size={15} />
                        </button>
                      </form>
                    </div>
                  </div>
                </div>

                {/* SLIDE 3: Capabilities (Compact 2x2 frosted grid) */}
                <div className="landing-window-slide" aria-label="PRAVAHA Capabilities">
                  <div className="landing-slide-content landing-slide-features landing-glass-stage">
                    <span className="landing-interior-badge">PRAVAHA PLATFORM</span>
                    <h2 className="landing-features-heading">
                      One Journey. <span className="landing-interior-italic">One Platform.</span>
                    </h2>

                    <div className="landing-features-grid">
                      {PLATFORM_FEATURES.map((feat) => {
                        const Icon = feat.icon;
                        return (
                          <div key={feat.title} className="landing-feature-glass-card">
                            <div className="landing-feature-icon">
                              <Icon size={15} />
                            </div>
                            <div className="landing-feature-body">
                              <h4>{feat.title}</h4>
                              <p>{feat.desc}</p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* SLIDE 4: Launch */}
                <div className="landing-window-slide" aria-label="Launch PRAVAHA">
                  <div className="landing-slide-content landing-slide-corridor landing-glass-stage">
                    <span className="landing-interior-badge">PRAVAHA LIVE CORRIDOR</span>

                    <h2 className="landing-interior-title">
                      Ready for <span className="landing-interior-italic">Departure</span>
                    </h2>

                    <div className="landing-corridor-route" aria-label="Corridor stations MUM to SBR">
                      <div className="landing-corridor-track-line" aria-hidden="true">
                        <span className="landing-corridor-pulse-marker" />
                      </div>
                      <div className="landing-corridor-nodes">
                        {CORRIDOR_NODES.map((code, idx) => (
                          <div key={code} className="landing-corridor-node">
                            <span className="landing-corridor-dot" />
                            <span className="mono landing-corridor-code">{code}</span>
                            {idx < CORRIDOR_NODES.length - 1 ? (
                              <span className="landing-corridor-arrow" aria-hidden="true">
                                →
                              </span>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="landing-corridor-actions">
                      <button
                        type="button"
                        className="landing-corridor-btn-primary"
                        onClick={handleOpenPortal}
                      >
                        <span>Enter Operations Portal</span>
                        <ArrowUpRight size={16} />
                      </button>
                      <button
                        type="button"
                        className="landing-corridor-btn-secondary"
                        onClick={() => handleJumpToSlide(0)}
                      >
                        <ArrowLeft size={15} />
                        <span>Back to Overview</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

              {/* Layer 2: Subtle diagonal glass reflection sheen */}
              <div className="landing-window-glass-sheen" aria-hidden="true" />

              {/* Layer 3: Photorealistic Cabin Interior Foreground Frame (cutout center window) */}
              <div className="landing-window-frame" aria-hidden="true">
                <img
                  src="/train-sunset-frame.png"
                  alt=""
                  className="landing-window-foreground-img"
                />
              </div>
            </div>

            {/* Layer 4: Pinned Station Indicator Navigation Dots */}
            <nav className="landing-window-dots" aria-label="Window experience sections">
              {WINDOW_STATIONS.map((station, idx) => {
                const isActive = activeSlide === idx;
                return (
                  <button
                    key={station.id}
                    type="button"
                    className={`landing-window-dot-btn${isActive ? ' active' : ''}`}
                    onClick={() => handleJumpToSlide(idx)}
                    aria-label={`Jump to ${station.label}`}
                    aria-current={isActive ? 'step' : undefined}
                  >
                    <span className="landing-window-dot-indicator" />
                    <span className="landing-window-dot-label">{station.short}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </section>
      </main>

      {/* Temporarily hidden footer so landing page has zero vertical scroll
      <footer id="contact" className="landing-footer">
        <div className="landing-footer-inner">
          <BrandLogo size={28} wordmarkSize={15} />
          <span>Mumbai–Ahmedabad High-Speed Rail Operations Portal</span>
        </div>
      </footer>
      */}
    </div>
  );
};
