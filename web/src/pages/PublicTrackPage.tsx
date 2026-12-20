import type { PublicSharedJourneyDto } from '@pravaha/contracts';
import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BrandLogo } from '../components/BrandLogo';
import { StatusPill } from '../components/StatusPill';
import { opsApi } from '../services/apiClient';

export const PublicTrackPage: React.FC = () => {
  const { token } = useParams<{ token: string }>();
  const [journey, setJourney] = useState<PublicSharedJourneyDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) {
      setError('Invalid tracking link.');
      setLoading(false);
      return;
    }

    let active = true;
    const load = async () => {
      try {
        const res = await opsApi.getPublicSharedJourney(token);
        if (active) {
          setJourney(res.sharedJourney);
          setError(null);
        }
      } catch (err) {
        if (active) {
          setError((err as Error).message || 'This shared journey link is invalid or has expired.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    const id = setInterval(() => void load(), 5000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [token]);

  return (
    <div className="ops-hydrate-shell" style={{ padding: '24px 16px' }}>
      <div className="card card-elevated" style={{ maxWidth: 640, width: '100%' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            marginBottom: 16,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <BrandLogo size={36} showWordmark={false} />
            <div>
              <div className="pravaha-wordmark" style={{ fontSize: 16 }}>
                PRAVAHA • SHARED JOURNEY TRACKER
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Read-only privacy-protected live progress view
              </div>
            </div>
          </div>
          <Link to="/" className="btn btn-secondary btn-sm">
            Operations Home
          </Link>
        </div>

        {loading ? (
          <div style={{ color: 'var(--text-secondary)', padding: '20px 0' }}>
            Loading shared journey status…
          </div>
        ) : error ? (
          <div
            role="alert"
            style={{
              padding: 16,
              borderRadius: 8,
              background: 'var(--status-cancelled-bg)',
              border: '1px solid var(--status-cancelled-border)',
              color: 'var(--status-cancelled)',
            }}
          >
            {error}
          </div>
        ) : journey ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                background: 'var(--status-delayed-bg)',
                border: '1px solid var(--status-delayed-border)',
                color: 'var(--status-delayed)',
                fontSize: 12.5,
                fontWeight: 600,
              }}
            >
              {journey.isSimulated
                ? `SIMULATED TRAIN MOVEMENT (${journey.telemetrySource} • ${journey.runMode}) — Illustrative prototype telemetry`
                : `Telemetry Source: ${journey.telemetrySource}`}
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                  Train #{journey.trainNumber} — {journey.trainName}
                </div>
                <div style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                  {journey.originName} ({journey.originCode}) → {journey.destinationName} (
                  {journey.destinationCode}) • {journey.travelDate}
                </div>
              </div>
              <StatusPill
                label={journey.runPhase}
                tone={
                  journey.runPhase === 'CANCELLED'
                    ? 'cancelled'
                    : journey.delayMinutes > 0
                      ? 'delayed'
                      : 'ontime'
                }
              />
            </div>

            <div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: 12.5,
                  marginBottom: 6,
                }}
              >
                <span>Progress: {Math.round(journey.progressRatio * 100)}%</span>
                <span className="mono">
                  {journey.currentKm.toFixed(1)} km • {journey.currentSpeedKmh} km/h
                </span>
              </div>
              <div
                style={{
                  height: 10,
                  borderRadius: 6,
                  background: 'var(--bg-secondary)',
                  overflow: 'hidden',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div
                  style={{
                    width: `${Math.max(4, Math.min(100, journey.progressRatio * 100))}%`,
                    height: '100%',
                    background: 'var(--accent)',
                  }}
                />
              </div>
            </div>

            <div className="grid-3">
              <div className="card" style={{ padding: 12 }}>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Next Station</div>
                <div className="mono" style={{ fontWeight: 700, marginTop: 2 }}>
                  {journey.nextStationCode || journey.destinationCode} (
                  {Math.round(journey.etaNextStationMin)} min)
                </div>
              </div>
              <div className="card" style={{ padding: 12 }}>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>ETA Destination</div>
                <div className="mono" style={{ fontWeight: 700, marginTop: 2 }}>
                  {Math.round(journey.etaDestinationMin)} min • Arr PF{' '}
                  {journey.destinationPlatform ?? 1}
                </div>
              </div>
              <div className="card" style={{ padding: 12 }}>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Schedule Status</div>
                <div className="mono" style={{ fontWeight: 700, marginTop: 2 }}>
                  {journey.delayMinutes > 0 ? `+${journey.delayMinutes} min delay` : 'On Time'}
                </div>
              </div>
            </div>

            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              Scheduled {journey.scheduledDepartureIst} → {journey.scheduledArrivalIst} IST · Last
              updated {new Date(journey.lastUpdatedAt).toLocaleTimeString()} · Link expires{' '}
              {new Date(journey.shareExpiresAt).toLocaleString()}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};
