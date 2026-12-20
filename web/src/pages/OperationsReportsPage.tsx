import { useQuery } from '@tanstack/react-query';
import { BarChart3, Download, Info, RefreshCw } from 'lucide-react';
import React, { useMemo } from 'react';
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

export const OperationsReportsPage: React.FC = () => {
  const overviewQuery = useQuery({
    queryKey: ['ops', 'overview'],
    queryFn: () => opsApi.getOverview(),
    refetchInterval: 10000,
  });

  const analyticsQuery = useQuery({
    queryKey: ['ops', 'analytics'],
    queryFn: () => opsApi.getAnalytics(),
    refetchInterval: 15000,
  });

  const loading = overviewQuery.isLoading || analyticsQuery.isLoading;
  const error = overviewQuery.error || analyticsQuery.error;

  const trains = overviewQuery.data?.trains ?? [];
  const kpis = overviewQuery.data?.kpis;
  const analytics = analyticsQuery.data;

  const stats = useMemo(() => {
    const totalTrains = trains.length || 1;
    const avgProgress = Math.round(
      trains.reduce((acc, t) => acc + t.simulation.progressRatio * 100, 0) / totalTrains
    );
    const totalDelayMin = trains.reduce((acc, t) => acc + t.simulation.delayMinutes, 0);
    const maxDelayMin = trains.reduce(
      (max, t) => (t.simulation.delayMinutes > max ? t.simulation.delayMinutes : max),
      0
    );
    const onTimePct = kpis
      ? Math.round((kpis.onTimeTrains / Math.max(1, kpis.totalScheduledTrains)) * 100)
      : 100;

    const bookingByState = analytics?.bookingSummary.byJourneyState ?? {};
    const totalRevenueInr = analytics?.bookingSummary.totalRevenueInr ?? 0;
    const totalBookingsCount = analytics?.bookingSummary.nonCancelledCount ?? kpis?.passengerBookings ?? 0;
    const totalRecordsCount = analytics?.bookingSummary.totalRecords ?? 0;
    const eventCounts = analytics?.eventSummary.byEventType ?? {};
    const totalEventsCount = analytics?.eventSummary.totalEvents ?? 0;

    const trainChart = trains.map((t) => ({
      name: t.trainNumber,
      progressPct: Math.round(t.simulation.progressRatio * 100),
      delayMin: t.simulation.delayMinutes,
      speedKmh: t.simulation.currentSpeedKmh,
    }));

    const stateChart = Object.entries(bookingByState).map(([state, count]) => ({
      state,
      count,
    }));

    return {
      avgProgress,
      totalDelayMin,
      maxDelayMin,
      onTimePct,
      totalRevenueInr,
      totalBookingsCount,
      totalRecordsCount,
      bookingByState,
      eventCounts,
      totalEventsCount,
      trainChart,
      stateChart,
    };
  }, [trains, kpis, analytics]);

  const handleExportCsv = () => {
    const header = [
      'TrainNumber',
      'TrainName',
      'Corridor',
      'DepartureIST',
      'ArrivalIST',
      'DurationMin',
      'Platform',
      'Phase',
      'ProgressPct',
      'SpeedKmh',
      'DelayMin',
      'BoardingStatus',
    ];
    const rows = trains.map((t) => [
      t.trainNumber,
      `"${t.trainName.replace(/"/g, '""')}"`,
      `${t.originCode}-${t.destinationCode}`,
      t.departureTime,
      t.arrivalTime,
      t.durationMinutes,
      t.assignedPlatform ?? 1,
      t.simulation.phase,
      Math.round(t.simulation.progressRatio * 100),
      t.simulation.currentSpeedKmh,
      t.simulation.delayMinutes,
      t.simulation.boardingStatus,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mahsr-operations-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="kpi-grid">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="skeleton" style={{ height: 100 }} />
          ))}
        </div>
        <div className="skeleton" style={{ height: 300 }} />
      </div>
    );
  }

  if (error || !kpis) {
    return (
      <div className="card" style={{ borderColor: 'var(--status-cancelled)' }}>
        <h2 style={{ fontSize: 16, marginBottom: 8, color: 'var(--status-cancelled)' }}>
          Unable to load Operations Reports
        </h2>
        <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginBottom: 14 }}>
          {(error as Error)?.message || 'Backend connection error'}
        </p>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => void overviewQuery.refetch()}
        >
          <RefreshCw size={15} /> Retry
        </button>
      </div>
    );
  }

  return (
    <>
      {/* Prototype Metrics Notice & Export */}
      <div
        className="card"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Info size={18} color="var(--accent)" />
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 700 }}>
              Corridor Operations Analytics & Performance Summary
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Metrics are calculated directly from live PostgreSQL booking records and simulated corridor kinematics.
            </div>
          </div>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={handleExportCsv}>
          <Download size={14} /> Export CSV Summary
        </button>
      </div>

      {/* Report Summary KPIs */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">Schedule Adherence</span>
          <span className="kpi-value" style={{ color: 'var(--status-ontime)' }}>
            {stats.onTimePct}%
          </span>
          <span className="kpi-meta">
            {kpis.onTimeTrains} / {kpis.totalScheduledTrains} services on schedule
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Cumulative Delay (Sim)</span>
          <span
            className="kpi-value"
            style={{ color: stats.totalDelayMin > 0 ? 'var(--status-delayed)' : 'var(--text-primary)' }}
          >
            {stats.totalDelayMin}m
          </span>
          <span className="kpi-meta">Max single train delay: {stats.maxDelayMin}m</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Avg Corridor Completion</span>
          <span className="kpi-value" style={{ color: 'var(--primary)' }}>
            {stats.avgProgress}%
          </span>
          <span className="kpi-meta">{kpis.completedJourneys} completed terminus runs</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Passenger Bookings</span>
          <span className="kpi-value">{kpis.passengerBookings}</span>
          <span className="kpi-meta">
            ₹{stats.totalRevenueInr.toLocaleString('en-IN')} total corridor revenue ({stats.totalBookingsCount} active bookings)
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Platform Utilization</span>
          <span className="kpi-value" style={{ color: 'var(--status-boarding)' }}>
            {kpis.platformOccupancyPct}%
          </span>
          <span className="kpi-meta">
            {kpis.occupiedPlatforms} / {kpis.totalPlatforms} platforms occupied
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Logged Audit Events</span>
          <span className="kpi-value">{stats.totalEventsCount}</span>
          <span className="kpi-meta">Operational & simulator history</span>
        </div>
      </div>

      {/* Charts */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <span className="card-title">Train Corridor Progress vs Delay (Simulated)</span>
            <BarChart3 size={16} color="var(--accent)" />
          </div>
          <div style={{ width: '100%', height: 240 }}>
            <ResponsiveContainer>
              <BarChart data={stats.trainChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                <XAxis dataKey="name" stroke="var(--chart-axis)" fontSize={11} />
                <YAxis stroke="var(--chart-axis)" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    background: 'var(--chart-tooltip-bg)',
                    border: '1px solid var(--chart-tooltip-border)',
                    borderRadius: 8,
                    color: 'var(--chart-tooltip-text)',
                    boxShadow: 'var(--shadow-elevated)',
                  }}
                />
                <Bar dataKey="progressPct" name="Progress %" fill="#6B9071" radius={[4, 4, 0, 0]} />
                <Bar dataKey="delayMin" name="Delay (min)" fill="#6D2932" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <span className="card-title">Passenger Booking Lifecycle Distribution</span>
            <span className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Total: {stats.totalRecordsCount} bookings
            </span>
          </div>
          {stats.stateChart.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              No booking records available yet.
            </p>
          ) : (
            <div style={{ width: '100%', height: 240 }}>
              <ResponsiveContainer>
                <BarChart data={stats.stateChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                  <XAxis dataKey="state" stroke="var(--chart-axis)" fontSize={10} />
                  <YAxis stroke="var(--chart-axis)" fontSize={11} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      background: 'var(--chart-tooltip-bg)',
                      border: '1px solid var(--chart-tooltip-border)',
                      borderRadius: 8,
                      color: 'var(--chart-tooltip-text)',
                      boxShadow: 'var(--shadow-elevated)',
                    }}
                  />
                  <Bar dataKey="count" name="Bookings" fill="#6B9071" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Per-Train Adherence & Performance Table + Event Summary */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <span className="card-title">Train Performance & Schedule Adherence</span>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Simulated Kinematics</span>
          </div>
          <div className="table-wrap">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>Train</th>
                  <th>Corridor</th>
                  <th>Booked</th>
                  <th>Speed</th>
                  <th>Adherence</th>
                </tr>
              </thead>
              <tbody>
                {trains.map((t) => (
                  <tr key={t.scheduleId}>
                    <td className="mono" style={{ fontWeight: 700 }}>{t.trainNumber}</td>
                    <td>{t.originCode} → {t.destinationCode}</td>
                    <td className="mono">{t.bookingCount ?? '—'}</td>
                    <td className="mono">{t.simulation.currentSpeedKmh} km/h</td>
                    <td>
                      <StatusPill
                        label={
                          t.simulation.delayMinutes > 0
                            ? `+${t.simulation.delayMinutes}m Delay`
                            : 'On Schedule'
                        }
                        tone={toneFromSim(
                          t.simulation.phase,
                          t.simulation.delayMinutes,
                          t.simulation.boardingStatus
                        )}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <span className="card-title">Operational Activity Breakdown (Persisted Events)</span>
            <span className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {stats.totalEventsCount} total
            </span>
          </div>
          {Object.keys(stats.eventCounts).length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>No events logged yet.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {Object.entries(stats.eventCounts).map(([type, count]) => (
                <div
                  key={type}
                  className="sub-surface"
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <span className="mono" style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--primary)' }}>
                    {type}
                  </span>
                  <span className="mono" style={{ fontSize: 14, fontWeight: 800 }}>
                    {count}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
};
