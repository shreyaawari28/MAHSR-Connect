import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Radio } from 'lucide-react';
import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { StatusPill, toneFromSim } from '../components/StatusPill';
import { useOperations } from '../context/OperationsContext';
import { opsApi } from '../services/apiClient';

export const TrainDetailPage: React.FC = () => {
  const { scheduleId } = useParams();
  const id = Number(scheduleId);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { pushToast } = useOperations();

  const { data, isLoading, error } = useQuery({
    queryKey: ['ops', 'train', id],
    queryFn: () => opsApi.getTrainDetail(id),
    enabled: !Number.isNaN(id),
    refetchInterval: 6000,
  });

  const actionMut = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['ops'] });
      pushToast({ title: 'Operation Executed', variant: 'success' });
    },
    onError: (err) => {
      pushToast({ title: 'Action Failed', description: (err as Error).message, variant: 'error' });
    },
  });

  if (isLoading) {
    return <div className="skeleton" style={{ height: 360 }} />;
  }

  if (error || !data) {
    return (
      <div className="card">
        <p style={{ color: 'var(--status-cancelled)' }}>{(error as Error)?.message || 'Train not found'}</p>
        <button type="button" className="btn btn-secondary" style={{ marginTop: 12 }} onClick={() => navigate('/trains')}>
          Back to Trains
        </button>
      </div>
    );
  }

  const t = data.train;
  const sim = t.simulation;
  const tone = toneFromSim(sim.phase, sim.delayMinutes, sim.boardingStatus);

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('/trains')}>
          <ArrowLeft size={15} /> All Trains
        </button>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={actionMut.isPending}
            onClick={() => actionMut.mutate(() => opsApi.openBoarding(t.scheduleId))}
          >
            Open Boarding
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => navigate(`/platforms?station=${t.originCode}`)}
          >
            Manage Platform
          </button>
        </div>
      </div>

      {/* Header Summary Card */}
      <div className="card card-elevated">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 14 }}>
          <div>
            <div style={{ fontSize: 12, color: 'var(--primary)', fontWeight: 700 }}>
              TRAIN #{t.trainNumber} • {t.serviceType.replace('_', ' ')} • {t.direction}
            </div>
            <h2 style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{t.trainName}</h2>
            <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 4 }}>
              {t.routeName} • {t.departureTime} – {t.arrivalTime} ({t.durationMinutes} min)
            </p>
          </div>
          <StatusPill label={sim.phase.replace('_', ' ')} tone={tone} pulse={sim.isRunning} />
        </div>

        <div className="kpi-grid" style={{ marginTop: 18 }}>
          <div className="kpi-card">
            <span className="kpi-label">Current Location</span>
            <span className="kpi-value mono" style={{ fontSize: 20 }}>{sim.currentStationCode || t.originCode}</span>
            <span className="kpi-meta">{sim.currentKm.toFixed(1)} km • {sim.currentSpeedKmh} km/h</span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Next Station</span>
            <span className="kpi-value mono" style={{ fontSize: 20, color: 'var(--primary)' }}>
              {sim.nextStationCode || t.destinationCode}
            </span>
            <span className="kpi-meta">ETA {Math.round(sim.etaNextStationMin)} min</span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Assigned Platform</span>
            <span className="kpi-value mono" style={{ fontSize: 20 }}>PF {sim.activePlatform}</span>
            <span className="kpi-meta">Boarding: {sim.boardingStatus}</span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">Active Delay</span>
            <span
              className="kpi-value mono"
              style={{ fontSize: 20, color: sim.delayMinutes > 0 ? 'var(--status-delayed)' : 'var(--status-ontime)' }}
            >
              {sim.delayMinutes > 0 ? `+${sim.delayMinutes}m` : 'On Time'}
            </span>
            <span className="kpi-meta">Dest ETA: {Math.round(sim.etaDestinationMin)}m</span>
          </div>
        </div>
      </div>

      <div className="grid-2">
        {/* Stop-by-stop Timetable */}
        <div className="card">
          <div className="card-header">
            <span className="card-title">Stop-by-Stop Timetable ({t.stops.length} Stops)</span>
          </div>
          <div className="table-wrap">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Station</th>
                  <th>Arr</th>
                  <th>Dep</th>
                  <th>PF</th>
                  <th>km</th>
                </tr>
              </thead>
              <tbody>
                {t.stops.map((st) => (
                  <tr key={st.code}>
                    <td className="mono">{st.stopSequence}</td>
                    <td>
                      <strong>{st.name}</strong> <span className="mono" style={{ color: 'var(--primary)' }}>({st.code})</span>
                    </td>
                    <td className="mono">{st.scheduledArrival}</td>
                    <td className="mono">{st.scheduledDeparture}</td>
                    <td className="mono">PF {st.platform}</td>
                    <td className="mono">{st.distanceKm}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Coaches & Booking Summary */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="card">
            <div className="card-header">
              <span className="card-title">Coach Consist & Occupancy</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
              {t.coaches.map((c) => (
                <div key={c.id} className="sub-surface">
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                    <span className="mono" style={{ color: 'var(--primary)' }}>{c.coachCode}</span>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{c.layoutType}</span>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 4 }}>{c.coachClass}</div>
                  <div className="mono" style={{ fontSize: 13, fontWeight: 600, marginTop: 6 }}>
                    {c.occupiedCount} / {c.seatCount} seats
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <span className="card-title">Passenger Booking Lifecycle Summary</span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              {Object.entries(t.bookingSummary).length === 0 ? (
                <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>No bookings recorded for this schedule yet.</span>
              ) : (
                Object.entries(t.bookingSummary).map(([state, count]) => (
                  <div key={state} className="sub-surface" style={{ padding: '8px 12px', fontSize: 12.5 }}>
                    <strong>{state}:</strong> <span className="mono" style={{ color: 'var(--primary)', fontWeight: 700 }}>{count}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <span className="card-title">Recent Train Events</span>
              <Radio size={15} color="var(--primary)" />
            </div>
            {t.recentEvents.length === 0 ? (
              <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>No simulator events recorded yet.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {t.recentEvents.slice(0, 6).map((ev) => (
                  <div
                    key={ev.id}
                    className="sub-surface"
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 12,
                      padding: '8px 10px',
                    }}
                  >
                    <span className="mono" style={{ color: 'var(--primary)', fontWeight: 600 }}>{ev.event_type}</span>
                    <span className="mono" style={{ color: 'var(--text-muted)' }}>
                      {new Date(ev.created_at).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
};
