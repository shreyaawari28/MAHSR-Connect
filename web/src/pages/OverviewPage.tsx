import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  Radio,
  RefreshCw,
  Split,
  TrainFront,
} from 'lucide-react';
import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { StatusPill, toneFromSim } from '../components/StatusPill';
import { opsApi } from '../services/apiClient';

export const OverviewPage: React.FC = () => {
  const navigate = useNavigate();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['ops', 'overview'],
    queryFn: () => opsApi.getOverview(),
    refetchInterval: 10000,
  });

  if (isLoading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="skeleton" style={{ height: 112 }} />
        <div className="kpi-primary-grid">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="skeleton" style={{ height: 108 }} />
          ))}
        </div>
        <div className="skeleton" style={{ height: 320 }} />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="card" style={{ borderColor: 'var(--status-cancelled-border)' }}>
        <h2 style={{ fontSize: 16, marginBottom: 8, color: 'var(--status-cancelled)' }}>
          Unable to load Operations Overview
        </h2>
        <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginBottom: 14 }}>
          {(error as Error)?.message || 'Backend connection error'}
        </p>
        <button type="button" className="btn btn-secondary" onClick={() => void refetch()}>
          <RefreshCw size={15} /> Retry
        </button>
      </div>
    );
  }

  const { kpis, trains, alerts, recentEvents } = data;

  const primaryKpis = [
    {
      label: 'Active Trains',
      value: kpis.activeTrains,
      meta: 'Boarding / En-route / Approaching',
      accent: '#6B9071',
      glow: 'inset 3px 0 14px -8px rgba(107, 144, 113, 0.45)',
    },
    {
      label: 'On-Time Services',
      value: kpis.onTimeTrains,
      meta: 'Zero active delay',
      accent: '#6B9071',
      glow: 'inset 3px 0 14px -8px rgba(107, 144, 113, 0.45)',
    },
    {
      label: 'Boarding Now',
      value: kpis.boardingTrains,
      meta: 'Open gate boarding',
      accent: '#6D2932',
      glow: 'inset 3px 0 14px -8px rgba(109, 41, 50, 0.55)',
    },
    {
      label: 'Delayed Trains',
      value: kpis.delayedTrains,
      meta: 'Active schedule delay',
      accent: '#6D2932',
      glow: 'inset 3px 0 14px -8px rgba(109, 41, 50, 0.55)',
    },
  ];

  const secondaryKpis = [
    { label: 'Scheduled Trains', value: kpis.totalScheduledTrains, meta: 'Full 12-station corridor' },
    { label: 'Completed Runs', value: kpis.completedJourneys, meta: 'Arrived at terminus' },
    { label: 'Passenger Bookings', value: kpis.passengerBookings, meta: `${kpis.onboardPassengers} onboard now` },
    { label: 'Platform Occupancy', value: `${kpis.platformOccupancyPct}%`, meta: `${kpis.occupiedPlatforms} / ${kpis.totalPlatforms} platforms` },
  ];

  const chartData = trains.map((t) => ({
    name: t.trainNumber,
    progress: Math.round(t.simulation.progressRatio * 100),
    delay: t.simulation.delayMinutes,
  }));

  return (
    <>
      {/* Corridor Command Strip */}
      <section className="ops-command-strip" aria-label="MAHSR Corridor Overview">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: '1 1 420px' }}>
          <div className="corridor-eyebrow">
            <span className="corridor-eyebrow-bar" />
            <span>MUMBAI BKC ↔ SABARMATI • 508 KM HIGH-SPEED CORRIDOR</span>
          </div>
          <h1 style={{ fontSize: 'clamp(22px, 2.5vw, 30px)', fontWeight: 800, letterSpacing: '-0.03em' }}>
            PRAVAHA <span className="editorial-accent">Operations</span> Control Centre
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', maxWidth: 640, lineHeight: 1.5 }}>
            Unified dispatch for {kpis.totalScheduledTrains} corridor trains — coordinating live schedules, station platforms, digital QR boarding, and corridor telemetry.
          </p>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 12 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'center' }}>
            <div style={{ textAlign: 'right' }}>
              <div className="field-label" style={{ marginBottom: 2, color: '#AEC3B0' }}>On-Time Rate</div>
              <div className="mono" style={{ fontSize: 18, fontWeight: 700, color: '#6B9071' }}>
                {kpis.totalScheduledTrains > 0
                  ? `${Math.round((kpis.onTimeTrains / kpis.totalScheduledTrains) * 100)}%`
                  : '100%'}
              </div>
            </div>
            <div style={{ width: 1, height: 28, background: 'rgba(174, 195, 176, 0.16)' }} />
            <div style={{ textAlign: 'right' }}>
              <div className="field-label" style={{ marginBottom: 2, color: '#AEC3B0' }}>Active Fleet</div>
              <div className="mono" style={{ fontSize: 18, fontWeight: 700, color: '#E3EED4' }}>
                {kpis.activeTrains} / {kpis.totalScheduledTrains}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => navigate('/tracking')}
            >
              <Radio size={14} /> Live Corridor Map
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => navigate('/trains')}
            >
              <TrainFront size={14} /> Manage Fleet
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => navigate('/platforms')}
            >
              <Split size={14} /> Platform Control
            </button>
          </div>
        </div>
      </section>

      {/* Primary KPIs */}
      <div className="kpi-primary-grid">
        {primaryKpis.map((k) => (
          <div
            key={k.label}
            className="kpi-primary-card"
            style={{
              borderLeftColor: k.accent,
              boxShadow: `${k.glow}, inset 0 1px 0 rgba(227, 238, 212, 0.08), var(--shadow-card)`,
            }}
          >
            <span className="kpi-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: k.accent, display: 'inline-block' }} />
              {k.label}
            </span>
            <span className="kpi-value">
              {k.value}
            </span>
            <span className="kpi-meta">{k.meta}</span>
          </div>
        ))}
      </div>

      {/* Secondary Metrics Strip */}
      <div className="kpi-secondary-strip">
        {secondaryKpis.map((k) => (
          <div key={k.label} className="kpi-secondary-cell">
            <span className="kpi-label">{k.label}</span>
            <span className="kpi-value" style={{ fontSize: 20, color: '#E3EED4' }}>
              {k.value}
            </span>
            <span className="kpi-meta">{k.meta}</span>
          </div>
        ))}
      </div>

      {/* Active Alerts & Corridor Progress Chart */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <span className="card-title">Active Operational Alerts</span>
            <span className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {alerts.length} active
            </span>
          </div>
          {alerts.length === 0 ? (
            <p style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>
              All 8 corridor services operating normally with zero active delays or warnings.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {alerts.map((a) => (
                <div
                  key={a.id}
                  onClick={() => navigate(`/trains/${a.scheduleId}`)}
                  className="sub-surface"
                  style={{
                    borderColor:
                      a.severity === 'WARNING'
                        ? 'var(--status-delayed-border)'
                        : 'var(--status-boarding-border)',
                    background:
                      a.severity === 'WARNING'
                        ? 'var(--status-delayed-bg)'
                        : 'var(--status-boarding-bg)',
                    cursor: 'pointer',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <AlertTriangle
                      size={18}
                      color={a.severity === 'WARNING' ? 'var(--status-delayed)' : 'var(--status-boarding)'}
                    />
                    <div>
                      <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>{a.title}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{a.detail}</div>
                    </div>
                  </div>
                  <ArrowRight size={16} color="var(--text-secondary)" />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <span className="card-title">Corridor Progress & Delay Snapshot</span>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>% Route Complete</span>
          </div>
          <div style={{ width: '100%', height: 220 }}>
            <ResponsiveContainer>
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                <XAxis dataKey="name" stroke="var(--chart-axis)" fontSize={11} />
                <YAxis stroke="var(--chart-axis)" fontSize={11} domain={[0, 100]} />
                <Tooltip
                  contentStyle={{
                    background: 'var(--chart-tooltip-bg)',
                    border: '1px solid var(--chart-tooltip-border)',
                    borderRadius: 8,
                    color: 'var(--chart-tooltip-text)',
                    boxShadow: 'var(--shadow-elevated)',
                  }}
                />
                <Bar dataKey="progress" name="Progress %" fill="#6B9071" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Train Activity & Upcoming Departures */}
      <div className="card">
        <div className="card-header">
          <span className="card-title">Live Train Activity & Departures</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => navigate('/trains')}
          >
            View All Trains <ArrowRight size={14} />
          </button>
        </div>

        <div className="table-wrap">
          <table className="ops-table">
            <thead>
              <tr>
                <th>Train</th>
                <th>Corridor</th>
                <th>Departure</th>
                <th>Platform</th>
                <th>Location</th>
                <th>Next Stop</th>
                <th>ETA Dest</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {trains.map((t) => {
                const tone = toneFromSim(
                  t.simulation.phase,
                  t.simulation.delayMinutes,
                  t.simulation.boardingStatus
                );
                const statusLabel =
                  t.simulation.delayMinutes > 0
                    ? `Delayed +${t.simulation.delayMinutes}m`
                    : t.simulation.boardingStatus === 'OPEN'
                    ? 'Boarding'
                    : t.simulation.phase.replace('_', ' ');

                return (
                  <tr
                    key={t.scheduleId}
                    className="clickable"
                    onClick={() => navigate(`/trains/${t.scheduleId}`)}
                  >
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <TrainFront size={16} color="var(--primary)" />
                        <div>
                          <div className="mono" style={{ fontWeight: 700 }}>{t.trainNumber}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{t.trainName}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span style={{ fontWeight: 600 }}>{t.originCode} → {t.destinationCode}</span>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t.direction}</div>
                    </td>
                    <td className="mono">{t.departureTime}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/platforms?station=${t.originCode}`);
                        }}
                      >
                        PF {t.assignedPlatform}
                      </button>
                    </td>
                    <td className="mono">{t.simulation.currentStationCode || t.originCode}</td>
                    <td className="mono">{t.simulation.nextStationCode || t.destinationCode}</td>
                    <td className="mono">{Math.round(t.simulation.etaDestinationMin)}m</td>
                    <td>
                      <StatusPill label={statusLabel} tone={tone} pulse={t.simulation.isRunning} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Platform Overview Cards */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 16,
            flexWrap: 'wrap',
            padding: '18px 22px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--bg-secondary)',
          }}
        >
          <div>
            <div className="card-title" style={{ fontSize: 16 }}>
              Platform Overview (Terminals & Key Hubs)
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
              Authoritative platform & boarding gate status across 12 corridor hubs
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => navigate('/platforms')}
          >
            Open Platform Control <ArrowRight size={14} />
          </button>
        </div>

        <div className="grid-3" style={{ gap: 12, padding: 20 }}>
          {(['MUM', 'SRT', 'VDD', 'ADI', 'SBR', 'THN'] as const).map((code) => {
            const stationTrains = trains.filter((t) => t.originCode === code);
            const activeTrain = stationTrains[0];
            return (
              <div
                key={code}
                onClick={() => navigate(`/platforms?station=${code}`)}
                className="sub-surface"
                style={{
                  cursor: 'pointer',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <div>
                  <div className="mono" style={{ fontWeight: 700, color: 'var(--primary)' }}>
                    {code}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                    {activeTrain
                      ? `Train #${activeTrain.trainNumber} • PF ${activeTrain.assignedPlatform}`
                      : 'Intermediate Corridor Hub'}
                  </div>
                </div>
                <StatusPill
                  label={activeTrain ? activeTrain.simulation.boardingStatus : 'MONITORED'}
                  tone={
                    activeTrain?.simulation.boardingStatus === 'OPEN' ? 'boarding' : 'ontime'
                  }
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* Recent Operational Events */}
      <div className="card">
        <div className="card-header">
          <span className="card-title">Recent Operational & Simulator Events</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => navigate('/events')}
          >
            Full Audit Log <ArrowRight size={14} />
          </button>
        </div>

        {recentEvents.length === 0 ? (
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>
            No operational events logged yet. Trigger boarding, platform changes, or simulator ticks to view live audit records.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {recentEvents.slice(0, 8).map((ev) => (
              <div
                key={ev.id}
                onClick={() => navigate(`/trains/${ev.scheduleId}`)}
                className="sub-surface"
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  cursor: 'pointer',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Clock size={15} color="var(--primary)" />
                  <div>
                    <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: 'var(--primary)' }}>
                      {ev.eventType}
                    </span>
                    <span style={{ marginLeft: 8, fontSize: 13, fontWeight: 600 }}>
                      Train {ev.trainNumber} ({ev.trainName})
                    </span>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                      Source: {ev.triggeredBy} • {JSON.stringify(ev.payload)}
                    </div>
                  </div>
                </div>
                <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                  {new Date(ev.createdAt).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
};
