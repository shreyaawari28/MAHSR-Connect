import { SIMULATOR_BOUNDS, SIMULATOR_SPEED_PRESETS } from '@pravaha/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  Clock,
  Cpu,
  FastForward,
  Flag,
  Gauge,
  History,
  Pause,
  Play,
  Radio,
  RotateCcw,
  ShieldAlert,
  TrainFront,
  Zap,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ConfirmModal } from '../components/ConfirmModal';
import { StatusPill, toneFromSim } from '../components/StatusPill';
import { useOperations } from '../context/OperationsContext';
import { opsApi } from '../services/apiClient';
import { OpsTrainSummary } from '../types/operations';

type SimTab = 'overview' | 'runs' | 'scenarios' | 'clock' | 'history';

const SIM_TABS: Array<{ id: SimTab; label: string; icon: React.ComponentType<{ size?: number }> }> = [
  { id: 'overview', label: 'Overview', icon: Activity },
  { id: 'runs', label: 'Train Runs', icon: TrainFront },
  { id: 'scenarios', label: 'Scenario Builder', icon: Zap },
  { id: 'clock', label: 'Simulation Clock', icon: Clock },
  { id: 'history', label: 'History', icon: History },
];

const SPEED_PRESETS = SIMULATOR_SPEED_PRESETS;

function formatClockMinToIst(totalMin: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.floor(totalMin)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm} IST`;
}

function runScope(train: OpsTrainSummary | null | undefined) {
  if (!train) return undefined;
  return {
    ...(train.trainRunId ? { trainRunId: train.trainRunId } : {}),
    ...(train.runDate ? { runDate: train.runDate } : {}),
    ...(train.runMode ? { runMode: train.runMode } : {}),
  };
}

export const SimulatorPage: React.FC = () => {
  const { user, isWsConnected, recentLiveEvents, pushToast } = useOperations();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const rawTab = searchParams.get('tab') as SimTab | null;
  const activeTab: SimTab = SIM_TABS.some((t) => t.id === rawTab) ? (rawTab as SimTab) : 'overview';

  const setActiveTab = (tab: SimTab) => {
    setSearchParams({ tab }, { replace: true });
  };

  const [selectedScheduleId, setSelectedScheduleId] = useState<number>(1);
  const [delayMinutes, setDelayMinutes] = useState<number>(10);
  const [delayReason, setDelayReason] = useState('Signal clearance speed restriction');
  const [customSpeed, setCustomSpeed] = useState<string>('120');
  const [customAdvanceMin, setCustomAdvanceMin] = useState<string>('15');
  const [historyScheduleFilter, setHistoryScheduleFilter] = useState<string>('ALL');
  const [historyEventFilter, setHistoryEventFilter] = useState<string>('ALL');
  const [confirmResetTarget, setConfirmResetTarget] = useState<'single' | 'all' | null>(null);

  const isAdmin = user?.role === 'OPERATIONS_ADMIN';

  const trainsQuery = useQuery({
    queryKey: ['ops', 'trains'],
    queryFn: () => opsApi.getTrains(),
    enabled: isAdmin,
    refetchInterval: 3000,
  });

  const clockQuery = useQuery({
    queryKey: ['ops', 'clock', 'LIVE'],
    queryFn: () => opsApi.getSimulatorClock('LIVE'),
    enabled: isAdmin,
    refetchInterval: 3000,
  });

  const eventsQuery = useQuery({
    queryKey: [
      'ops',
      'events',
      {
        scheduleId: historyScheduleFilter === 'ALL' ? undefined : Number(historyScheduleFilter),
        eventType: historyEventFilter,
      },
    ],
    queryFn: () =>
      opsApi.getEvents({
        scheduleId: historyScheduleFilter === 'ALL' ? undefined : Number(historyScheduleFilter),
        eventType: historyEventFilter,
      }),
    enabled: isAdmin,
    refetchInterval: 4000,
  });

  const trains = trainsQuery.data?.trains ?? [];
  const activeClock = clockQuery.data?.clock ?? trainsQuery.data?.clock ?? null;
  const selectedTrain: OpsTrainSummary | null =
    trains.find((t) => t.scheduleId === selectedScheduleId) ?? trains[0] ?? null;

  useEffect(() => {
    const sp = selectedTrain?.simulation.speedMultiplier ?? activeClock?.speedMultiplier;
    if (sp !== undefined) {
      setCustomSpeed(String(sp));
    }
  }, [selectedTrain?.scheduleId, selectedTrain?.simulation.speedMultiplier, activeClock?.speedMultiplier]);

  const fleetStats = useMemo(() => {
    const running = trains.filter((t) => t.simulation.isRunning).length;
    const boarding = trains.filter((t) => t.simulation.boardingStatus === 'OPEN').length;
    const scheduled = trains.filter((t) => t.simulation.phase === 'SCHEDULED').length;
    const enRoute = trains.filter((t) => t.simulation.phase === 'EN_ROUTE').length;
    const approaching = trains.filter((t) => t.simulation.phase === 'APPROACHING').length;
    const arrived = trains.filter((t) => t.simulation.phase === 'ARRIVED').length;
    const delayed = trains.filter((t) => t.simulation.delayMinutes > 0).length;
    const maxDelay = trains.reduce(
      (max, t) => (t.simulation.delayMinutes > max ? t.simulation.delayMinutes : max),
      0
    );
    const speeds = trains.map((t) => t.simulation.speedMultiplier);
    const minSp = speeds.length ? Math.min(...speeds) : 1;
    const maxSp = speeds.length ? Math.max(...speeds) : 1;
    return {
      running,
      boarding,
      scheduled,
      enRoute,
      approaching,
      arrived,
      delayed,
      maxDelay,
      speedRange: minSp === maxSp ? `${minSp}×` : `${minSp}× – ${maxSp}×`,
    };
  }, [trains]);

  const simMut = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: () => {
      setConfirmResetTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['ops'] });
    },
    onError: (err) => {
      setConfirmResetTarget(null);
      pushToast({
        title: 'Simulation Command Failed',
        description: (err as Error).message,
        variant: 'error',
      });
    },
  });

  if (!isAdmin) {
    return (
      <div className="card card-elevated" style={{ maxWidth: 560, margin: '24px auto', textAlign: 'center', padding: 28 }}>
        <div
          style={{
            width: 52,
            height: 52,
            borderRadius: '50%',
            background: 'var(--status-cancelled-bg)',
            color: 'var(--status-cancelled)',
            display: 'grid',
            placeItems: 'center',
            margin: '0 auto 14px',
          }}
        >
          <ShieldAlert size={26} />
        </div>
        <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>
          Administrator Privileges Required
        </h2>
        <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
          Simulation Centre controls mutate centralized backend train clocks and broadcast synthetic delays across the MAHSR corridor. Access is restricted strictly to accounts with{' '}
          <code className="mono" style={{ color: 'var(--accent)' }}>OPERATIONS_ADMIN</code> authorization.
        </p>
      </div>
    );
  }

  const renderTrainSelector = (idPrefix: string) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14 }}>
      <div style={{ minWidth: 280, flex: '1 1 320px', maxWidth: 480 }}>
        <label htmlFor={`${idPrefix}-train`} className="field-label">
          Target Train Schedule (Backend Single Source of Truth)
        </label>
        <select
          id={`${idPrefix}-train`}
          className="select"
          value={selectedTrain?.scheduleId ?? selectedScheduleId}
          onChange={(e) => setSelectedScheduleId(Number(e.target.value))}
        >
          {trains.map((t) => (
            <option key={t.scheduleId} value={t.scheduleId}>
              #{t.trainNumber} {t.trainName} ({t.originCode} → {t.destinationCode} • Dep {t.departureTime})
            </option>
          ))}
        </select>
      </div>

      {selectedTrain ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <StatusPill
            label={selectedTrain.simulation.isRunning ? 'CLOCK RUNNING' : 'CLOCK PAUSED'}
            tone={selectedTrain.simulation.isRunning ? 'ontime' : 'completed'}
            pulse={selectedTrain.simulation.isRunning}
          />
          <StatusPill
            label={selectedTrain.simulation.phase.replace('_', ' ')}
            tone={toneFromSim(
              selectedTrain.simulation.phase,
              selectedTrain.simulation.delayMinutes,
              selectedTrain.simulation.boardingStatus
            )}
          />
          {selectedTrain.simulation.delayMinutes > 0 ? (
            <StatusPill label={`+${selectedTrain.simulation.delayMinutes}m Delay`} tone="delayed" />
          ) : null}
        </div>
      ) : null}
    </div>
  );

  const handlePauseAll = () => {
    const runningTrains = trains.filter((t) => t.simulation.isRunning);
    if (runningTrains.length === 0 && !activeClock?.isRunning) {
      pushToast({ title: 'No Running Clocks', description: 'All train simulation clocks are already paused.', variant: 'info' });
      return;
    }
    simMut.mutate(async () => {
      await opsApi.pauseSimulatorClock('LIVE');
      await Promise.all(runningTrains.map((t) => opsApi.pauseSimulator(t.scheduleId, runScope(t))));
      pushToast({
        title: `Paused Simulation Clock`,
        description: 'Paused centralized clock and active corridor runs on backend.',
        variant: 'success',
      });
    });
  };

  const handleResetAll = () => {
    simMut.mutate(async () => {
      await opsApi.resetSimulatorClock({
        environment: 'LIVE',
        activeRunDate: activeClock?.activeRunDate,
        simMinutesSinceMidnight: 360,
      });
      await Promise.all(trains.map((t) => opsApi.resetSimulator(t.scheduleId, runScope(t))));
      pushToast({
        title: `Reset ${trains.length} Corridor Schedules`,
        description: 'Clock reset to 06:00 IST and all trains returned to 0% scheduled origin state.',
        variant: 'success',
      });
    });
  };

  const handleApplyCustomSpeed = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTrain) return;
    const sp = Math.round(Number(customSpeed));
    if (
      !Number.isFinite(sp) ||
      sp < SIMULATOR_BOUNDS.minSpeedMultiplier ||
      sp > SIMULATOR_BOUNDS.maxSpeedMultiplier
    ) {
      pushToast({
        title: 'Invalid Speed Multiplier',
        description: `Backend accepts integer multipliers between ${SIMULATOR_BOUNDS.minSpeedMultiplier}× and ${SIMULATOR_BOUNDS.maxSpeedMultiplier}×.`,
        variant: 'warning',
      });
      return;
    }
    simMut.mutate(async () => {
      await opsApi.setSimulatorClockSpeed('LIVE', sp);
      await opsApi.setSimulatorSpeed(selectedTrain.scheduleId, sp, runScope(selectedTrain));
      pushToast({
        title: `Clock Speed Set to ${sp}×`,
        description: `Updated centralized LIVE clock and Train #${selectedTrain.trainNumber} speed on backend.`,
        variant: 'success',
      });
    });
  };

  const handleAdvanceCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTrain) return;
    const mins = Number(customAdvanceMin);
    if (!Number.isFinite(mins) || mins < 0.1 || mins > 300) {
      pushToast({
        title: 'Invalid Time Step',
        description: 'Backend accepts manual time advancement between 0.1 and 300 minutes.',
        variant: 'warning',
      });
      return;
    }
    simMut.mutate(async () => {
      await opsApi.advanceSimulator(selectedTrain.scheduleId, mins, runScope(selectedTrain));
      pushToast({
        title: `Clock Advanced +${mins}m`,
        description: `Train #${selectedTrain.trainNumber} position recomputed by backend.`,
        variant: 'success',
      });
    });
  };

  return (
    <>
      {/* Simulation Environment Header + Tab Switcher */}
      <div className="card card-elevated" style={{ borderColor: 'var(--status-delayed-border)', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Cpu size={19} color="var(--status-delayed)" />
            <div>
              <div style={{ fontSize: 15, fontWeight: 700 }}>
                PRAVAHA Simulation Centre
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Centralized backend train kinematics, accelerated demo clocks, and synthetic event injection ({user.role})
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="mono" style={{ fontSize: 11.5, color: 'var(--accent)' }}>
              /api/operations/simulator/*
            </span>
            <StatusPill
              label={isWsConnected ? 'BACKEND SYNC LIVE' : 'REST POLLING'}
              tone={isWsConnected ? 'ontime' : 'delayed'}
              pulse={isWsConnected}
            />
          </div>
        </div>

        <div className="ops-tab-bar" role="tablist" aria-label="Simulation Centre Modules">
          {SIM_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`ops-tab-btn ${isActive ? 'active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
              >
                <Icon size={15} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' ? (
        <>
          <div className="kpi-grid">
            <div className="kpi-card">
              <span className="kpi-label">Centralized Corridor Clock</span>
              <span className="kpi-value mono" style={{ color: 'var(--accent)' }}>
                {activeClock ? formatClockMinToIst(activeClock.simMinutesSinceMidnight) : '06:00 IST'}
              </span>
              <span className="kpi-meta">
                {activeClock?.activeRunDate ?? 'LIVE'} • {activeClock?.isRunning ? 'RUNNING' : 'PAUSED'} •{' '}
                {fleetStats.running}/{trains.length} trains active
              </span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Corridor Phases</span>
              <span className="kpi-value mono" style={{ fontSize: 22, color: 'var(--status-boarding)' }}>
                {fleetStats.enRoute} En-Route
              </span>
              <span className="kpi-meta">
                {fleetStats.scheduled} scheduled • {fleetStats.approaching} approaching • {fleetStats.arrived} arrived
              </span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Injected Delays</span>
              <span
                className="kpi-value mono"
                style={{ color: fleetStats.delayed > 0 ? 'var(--status-delayed)' : 'var(--status-ontime)' }}
              >
                {fleetStats.delayed}
              </span>
              <span className="kpi-meta">
                {fleetStats.delayed > 0 ? `Max active delay: +${fleetStats.maxDelay}m` : 'Zero artificial delays active'}
              </span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">Clock Acceleration</span>
              <span className="kpi-value mono" style={{ fontSize: 22 }}>
                {fleetStats.speedRange}
              </span>
              <span className="kpi-meta">{fleetStats.boarding} schedule(s) in open boarding</span>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <span className="card-title">Fleet Simulation Matrix ({trains.length} Corridor Schedules)</span>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                  Live backend state across all MAHSR schedules. Select a train to inspect runs or adjust simulation timing.
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {activeClock?.isRunning ? (
                  <button
                    type="button"
                    className="btn btn-warning btn-sm"
                    disabled={simMut.isPending}
                    onClick={() => simMut.mutate(() => opsApi.pauseSimulatorClock('LIVE'))}
                  >
                    <Pause size={14} /> Pause Clock
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={simMut.isPending}
                    onClick={() =>
                      simMut.mutate(() =>
                        opsApi.startSimulatorClock({
                          environment: 'LIVE',
                          speedMultiplier: activeClock?.speedMultiplier,
                        })
                      )
                    }
                  >
                    <Play size={14} /> Start Clock
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-warning btn-sm"
                  disabled={simMut.isPending || (fleetStats.running === 0 && !activeClock?.isRunning)}
                  onClick={handlePauseAll}
                >
                  <Pause size={14} /> Pause Running ({fleetStats.running})
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={simMut.isPending || trains.length === 0}
                  onClick={() => setConfirmResetTarget('all')}
                >
                  <RotateCcw size={14} /> Reset Fleet
                </button>
              </div>
            </div>

            <div className="table-wrap">
              <table className="ops-table">
                <thead>
                  <tr>
                    <th>Train</th>
                    <th>Corridor</th>
                    <th>Phase</th>
                    <th>Progress</th>
                    <th>Speed / Clock</th>
                    <th>Delay</th>
                    <th>Controls</th>
                  </tr>
                </thead>
                <tbody>
                  {trains.map((t) => {
                    const pct = Math.round(t.simulation.progressRatio * 100);
                    return (
                      <tr key={t.scheduleId}>
                        <td>
                          <div className="mono" style={{ fontWeight: 700, color: 'var(--accent)' }}>
                            #{t.trainNumber}
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{t.trainName}</div>
                        </td>
                        <td className="mono">
                          {t.originCode} → {t.destinationCode}
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Dep {t.departureTime}</div>
                        </td>
                        <td>
                          <StatusPill
                            label={t.simulation.phase.replace('_', ' ')}
                            tone={toneFromSim(
                              t.simulation.phase,
                              t.simulation.delayMinutes,
                              t.simulation.boardingStatus
                            )}
                            pulse={t.simulation.isRunning}
                          />
                        </td>
                        <td style={{ minWidth: 130 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <div style={{ flex: 1, height: 6, background: 'var(--border-subtle)', borderRadius: 4, overflow: 'hidden' }}>
                              <div style={{ width: `${pct}%`, height: '100%', background: 'var(--primary)' }} />
                            </div>
                            <span className="mono" style={{ fontSize: 11.5 }}>{pct}%</span>
                          </div>
                        </td>
                        <td className="mono" style={{ fontSize: 12 }}>
                          {t.simulation.currentSpeedKmh} km/h • {t.simulation.speedMultiplier}×
                        </td>
                        <td
                          className="mono"
                          style={{
                            color: t.simulation.delayMinutes > 0 ? 'var(--status-delayed)' : 'var(--text-muted)',
                            fontWeight: t.simulation.delayMinutes > 0 ? 700 : 400,
                          }}
                        >
                          {t.simulation.delayMinutes > 0 ? `+${t.simulation.delayMinutes}m` : '0m'}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {t.simulation.isRunning ? (
                              <button
                                type="button"
                                className="btn btn-warning btn-sm"
                                disabled={simMut.isPending}
                                onClick={() =>
                                  simMut.mutate(() => opsApi.pauseSimulator(t.scheduleId, runScope(t)))
                                }
                              >
                                <Pause size={13} /> Pause
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={simMut.isPending || t.simulation.phase === 'ARRIVED'}
                                onClick={() =>
                                  simMut.mutate(() =>
                                    opsApi.startSimulator(
                                      t.scheduleId,
                                      t.simulation.speedMultiplier,
                                      runScope(t)
                                    )
                                  )
                                }
                              >
                                <Play size={13} /> {t.simulation.progressRatio > 0 ? 'Resume' : 'Start'}
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                setSelectedScheduleId(t.scheduleId);
                                setActiveTab('runs');
                              }}
                            >
                              Details
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}

      {/* TAB 2: TRAIN RUNS */}
      {activeTab === 'runs' ? (
        <>
          <div className="card">{renderTrainSelector('runs')}</div>

          {selectedTrain ? (
            <div className="card card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div className="card-header" style={{ marginBottom: 0 }}>
                <span className="card-title">
                  Train #{selectedTrain.trainNumber} Run Lifecycle & Live Kinematics
                </span>
                <span className="mono" style={{ fontSize: 12, color: 'var(--accent)' }}>
                  Elapsed Sim:{' '}
                  {(
                    selectedTrain.simulation.elapsedSimMinutes ??
                    selectedTrain.simulation.progressRatio * selectedTrain.durationMinutes
                  ).toFixed(1)}{' '}
                  min / {selectedTrain.durationMinutes} min
                </span>
              </div>

              <div className="kpi-grid">
                <div className="kpi-card">
                  <span className="kpi-label">Progress & Distance</span>
                  <span className="kpi-value mono">
                    {Math.round(selectedTrain.simulation.progressRatio * 100)}%
                  </span>
                  <span className="kpi-meta">{selectedTrain.simulation.currentKm.toFixed(1)} km covered</span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">Velocity & Clock</span>
                  <span className="kpi-value mono" style={{ color: 'var(--accent)' }}>
                    {selectedTrain.simulation.currentSpeedKmh} km/h
                  </span>
                  <span className="kpi-meta">{selectedTrain.simulation.speedMultiplier}× simulation speed</span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">Current / Next Hub</span>
                  <span className="kpi-value mono" style={{ fontSize: 20 }}>
                    {selectedTrain.simulation.currentStationCode || selectedTrain.originCode} →{' '}
                    {selectedTrain.simulation.nextStationCode || selectedTrain.destinationCode}
                  </span>
                  <span className="kpi-meta">Next ETA {Math.round(selectedTrain.simulation.etaNextStationMin)}m</span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">Dest ETA & Boarding</span>
                  <span className="kpi-value mono" style={{ fontSize: 20 }}>
                    {Math.round(selectedTrain.simulation.etaDestinationMin)}m
                  </span>
                  <span className="kpi-meta">
                    PF {selectedTrain.simulation.activePlatform} • {selectedTrain.simulation.boardingStatus}
                  </span>
                </div>
              </div>

              {/* Corridor Linear Progress Bar */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  <span className="mono">{selectedTrain.originCode} ({selectedTrain.departureTime})</span>
                  <span>Updated {new Date(selectedTrain.simulation.updatedAt).toLocaleTimeString()}</span>
                  <span className="mono">{selectedTrain.destinationCode} ({selectedTrain.arrivalTime})</span>
                </div>
                <div style={{ height: 10, borderRadius: 6, background: 'var(--border-subtle)', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${Math.round(selectedTrain.simulation.progressRatio * 100)}%`,
                      height: '100%',
                      background: selectedTrain.simulation.delayMinutes > 0 ? 'var(--status-delayed)' : 'var(--primary)',
                      transition: 'width 400ms ease-out',
                    }}
                  />
                </div>
              </div>

              {/* Run Controls */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {selectedTrain.simulation.isRunning ? (
                    <button
                      type="button"
                      className="btn btn-warning"
                      disabled={simMut.isPending}
                      onClick={() =>
                        simMut.mutate(() =>
                          opsApi.pauseSimulator(selectedTrain.scheduleId, runScope(selectedTrain))
                        )
                      }
                    >
                      <Pause size={15} /> Pause Run
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={simMut.isPending || selectedTrain.simulation.phase === 'ARRIVED'}
                      onClick={() =>
                        simMut.mutate(() =>
                          opsApi.startSimulator(
                            selectedTrain.scheduleId,
                            selectedTrain.simulation.speedMultiplier,
                            runScope(selectedTrain)
                          )
                        )
                      }
                    >
                      <Play size={15} /> {selectedTrain.simulation.progressRatio > 0 ? 'Resume Run' : 'Start Run'}
                    </button>
                  )}

                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={simMut.isPending || selectedTrain.simulation.phase === 'ARRIVED'}
                    onClick={() =>
                      simMut.mutate(() =>
                        opsApi.advanceSimulator(selectedTrain.scheduleId, 10, runScope(selectedTrain))
                      )
                    }
                  >
                    <FastForward size={15} /> Step +10m
                  </button>

                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={simMut.isPending}
                    onClick={() => setConfirmResetTarget('single')}
                  >
                    <RotateCcw size={15} /> Reset Run
                  </button>

                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={
                      simMut.isPending || selectedTrain.simulation.phase === 'CANCELLED'
                    }
                    onClick={() =>
                      simMut.mutate(async () => {
                        await opsApi.cancelSimulatorRun(
                          selectedTrain.scheduleId,
                          'Operations cancelled run for disruption recovery',
                          runScope(selectedTrain)
                        );
                        pushToast({
                          title: `Cancelled #${selectedTrain.trainNumber} Run`,
                          description: 'Passengers on this run now receive journey recovery offers.',
                          variant: 'warning',
                        });
                      })
                    }
                  >
                    Cancel Run
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setActiveTab('scenarios')}
                  >
                    <Zap size={14} /> Inject Event
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => navigate(`/trains/${selectedTrain.scheduleId}`)}
                  >
                    Open Operational View
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      {/* TAB 3: SCENARIO BUILDER */}
      {activeTab === 'scenarios' ? (
        <>
          <div className="card">{renderTrainSelector('scenario')}</div>

          {selectedTrain ? (
            <div className="grid-2">
              {/* Artificial Delay Injection */}
              <div className="card card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="card-header" style={{ marginBottom: 0 }}>
                  <span className="card-title">Inject Synthetic Schedule Delay</span>
                  <AlertTriangle size={17} color="var(--status-delayed)" />
                </div>
                <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  Broadcasts <code className="mono">TRAIN_DELAYED</code> through the centralized simulator and delivers real-time delay notifications to matching passengers.
                </p>

                <div className="grid-2" style={{ gap: 10 }}>
                  <div>
                    <label htmlFor="sc-delay-min" className="field-label">
                      Delay (1–180 Minutes)
                    </label>
                    <input
                      id="sc-delay-min"
                      type="number"
                      min={SIMULATOR_BOUNDS.minDelayMinutes}
                      max={SIMULATOR_BOUNDS.maxDelayMinutes}
                      className="input"
                      value={delayMinutes}
                      onChange={(e) => setDelayMinutes(Number(e.target.value))}
                    />
                  </div>
                  <div>
                    <label htmlFor="sc-delay-reason" className="field-label">
                      Operational Reason
                    </label>
                    <input
                      id="sc-delay-reason"
                      className="input"
                      value={delayReason}
                      onChange={(e) => setDelayReason(e.target.value)}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  className="btn btn-warning"
                  disabled={
                    simMut.isPending ||
                    delayMinutes < SIMULATOR_BOUNDS.minDelayMinutes ||
                    delayMinutes > SIMULATOR_BOUNDS.maxDelayMinutes
                  }
                  onClick={() =>
                    simMut.mutate(async () => {
                      await opsApi.triggerDelay(
                        selectedTrain.scheduleId,
                        delayMinutes,
                        delayReason,
                        runScope(selectedTrain)
                      );
                      pushToast({
                        title: `Delay +${delayMinutes}m Injected`,
                        description: `Train #${selectedTrain.trainNumber} updated and passengers notified.`,
                        variant: 'warning',
                      });
                    })
                  }
                >
                  <AlertTriangle size={15} /> Apply +{delayMinutes}m Delay & Notify Passengers
                </button>
              </div>

              {/* Artificial Phase & Presets */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="card-header" style={{ marginBottom: 0 }}>
                    <span className="card-title">Deterministic State & Phase Triggers</span>
                    <Zap size={17} color="var(--accent)" />
                  </div>
                  <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                    Trigger backend simulation phase transitions directly for testing passenger Journey Mode, approach alerts, or clean resets.
                  </p>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={simMut.isPending || selectedTrain.simulation.phase === 'ARRIVED'}
                      onClick={() =>
                        simMut.mutate(async () => {
                          await opsApi.triggerApproach(
                            selectedTrain.scheduleId,
                            runScope(selectedTrain)
                          );
                          pushToast({
                            title: 'Approach Triggered (88%)',
                            description: `Train #${selectedTrain.trainNumber} moved to APPROACHING phase.`,
                            variant: 'info',
                          });
                        })
                      }
                    >
                      <Flag size={15} /> Trigger Destination Approach (88%)
                    </button>

                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={simMut.isPending}
                      onClick={() =>
                        simMut.mutate(async () => {
                          await opsApi.openBoarding(
                            selectedTrain.scheduleId,
                            runScope(selectedTrain)
                          );
                          pushToast({
                            title: 'Simulated Boarding Opened',
                            description: `BOARDING_STARTED emitted for Train #${selectedTrain.trainNumber}.`,
                            variant: 'success',
                          });
                        })
                      }
                    >
                      <Zap size={15} /> Trigger Boarding Window
                    </button>

                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={simMut.isPending}
                      onClick={() => setConfirmResetTarget('single')}
                    >
                      <RotateCcw size={15} /> Reset Train State
                    </button>
                  </div>
                </div>

                <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="card-header" style={{ marginBottom: 0 }}>
                    <span className="card-title">Quick Disruption Drills (Real Backend Actions)</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ justifyContent: 'flex-start' }}
                      disabled={simMut.isPending}
                      onClick={() =>
                        simMut.mutate(() =>
                          opsApi.triggerDelay(
                            selectedTrain.scheduleId,
                            15,
                            'Signal clearance speed restriction (Simulation Drill)',
                            runScope(selectedTrain)
                          )
                        )
                      }
                    >
                      <AlertTriangle size={14} color="var(--status-delayed)" /> Signal Clearance Drill (+15m delay on #{selectedTrain.trainNumber})
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ justifyContent: 'flex-start' }}
                      disabled={simMut.isPending}
                      onClick={() =>
                        simMut.mutate(() =>
                          opsApi.triggerDelay(
                            selectedTrain.scheduleId,
                            25,
                            'Coastal monsoon corridor speed advisory (Simulation Drill)',
                            runScope(selectedTrain)
                          )
                        )
                      }
                    >
                      <AlertTriangle size={14} color="var(--status-delayed)" /> Monsoon Speed Advisory (+25m delay on #{selectedTrain.trainNumber})
                    </button>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.45, marginTop: 2 }}>
                    All actions execute directly against existing backend endpoints (`/delay`, `/trigger-approach`, `/open-boarding`, `/reset`). Automated multi-train ripple cascades and traction outages require future backend engine support.
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      {/* TAB 4: SIMULATION CLOCK */}
      {activeTab === 'clock' ? (
        <>
          <div className="card">{renderTrainSelector('clock')}</div>

          {selectedTrain ? (
            <div className="grid-2">
              {/* Time Acceleration */}
              <div className="card card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="card-header" style={{ marginBottom: 0 }}>
                  <span className="card-title">Time Acceleration Speed Multiplier</span>
                  <Gauge size={17} color="var(--accent)" />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 12px', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border-subtle)', fontSize: 13 }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Active Clock Speed (#{selectedTrain.trainNumber})</span>
                  <span className="mono" style={{ fontWeight: 800, color: 'var(--accent)' }}>
                    {selectedTrain.simulation.speedMultiplier}×
                  </span>
                </div>

                <div>
                  <span className="field-label">Preset Acceleration Factors</span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {SPEED_PRESETS.map((sp) => (
                      <button
                        key={sp}
                        type="button"
                        className={`btn btn-sm ${
                          selectedTrain.simulation.speedMultiplier === sp ? 'btn-primary' : 'btn-secondary'
                        }`}
                        disabled={simMut.isPending}
                        onClick={() => {
                          setCustomSpeed(String(sp));
                          simMut.mutate(async () => {
                            await opsApi.setSimulatorClockSpeed('LIVE', sp);
                            await opsApi.setSimulatorSpeed(
                              selectedTrain.scheduleId,
                              sp,
                              runScope(selectedTrain)
                            );
                          });
                        }}
                      >
                        {sp}×
                      </button>
                    ))}
                  </div>
                </div>

                <form onSubmit={handleApplyCustomSpeed} style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                  <div style={{ flex: 1 }}>
                    <label htmlFor="clock-custom-speed" className="field-label">
                      Custom Multiplier (1–600×)
                    </label>
                    <input
                      id="clock-custom-speed"
                      type="number"
                      min={SIMULATOR_BOUNDS.minSpeedMultiplier}
                      max={SIMULATOR_BOUNDS.maxSpeedMultiplier}
                      className="input"
                      value={customSpeed}
                      onChange={(e) => setCustomSpeed(e.target.value)}
                    />
                  </div>
                  <button type="submit" className="btn btn-primary" disabled={simMut.isPending}>
                    Apply Speed
                  </button>
                </form>
              </div>

              {/* Manual Time Advancement */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                <div className="card card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div className="card-header" style={{ marginBottom: 0 }}>
                    <span className="card-title">Manual Time Advancement</span>
                    <FastForward size={17} color="var(--accent)" />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 12px', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border-subtle)', fontSize: 13 }}>
                    <span style={{ color: 'var(--text-secondary)' }}>
                      Centralized LIVE Clock ({activeClock?.activeRunDate ?? 'LIVE'})
                    </span>
                    <span className="mono" style={{ fontWeight: 700, color: 'var(--accent)' }}>
                      {activeClock ? formatClockMinToIst(activeClock.simMinutesSinceMidnight) : '06:00 IST'} •{' '}
                      {activeClock?.isRunning ? 'RUNNING' : 'PAUSED'} • {activeClock?.speedMultiplier ?? 120}×
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {activeClock?.isRunning ? (
                      <button
                        type="button"
                        className="btn btn-warning btn-sm"
                        disabled={simMut.isPending}
                        onClick={() => simMut.mutate(() => opsApi.pauseSimulatorClock('LIVE'))}
                      >
                        <Pause size={13} /> Pause Clock
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={simMut.isPending}
                        onClick={() =>
                          simMut.mutate(() =>
                            opsApi.startSimulatorClock({
                              environment: 'LIVE',
                              speedMultiplier: activeClock?.speedMultiplier,
                            })
                          )
                        }
                      >
                        <Play size={13} /> Start / Resume Clock
                      </button>
                    )}
                    {[5, 15, 30, 60].map((m) => (
                      <button
                        key={`clk-${m}`}
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={simMut.isPending}
                        onClick={() => simMut.mutate(() => opsApi.advanceSimulatorClock('LIVE', m))}
                      >
                        <FastForward size={13} /> Clock +{m}m
                      </button>
                    ))}
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 12px', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border-subtle)', fontSize: 13 }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Elapsed Schedule Clock</span>
                    <span className="mono" style={{ fontWeight: 700 }}>
                      {(
                        selectedTrain.simulation.elapsedSimMinutes ??
                        selectedTrain.simulation.progressRatio * selectedTrain.durationMinutes
                      ).toFixed(1)}{' '}
                      / {selectedTrain.durationMinutes} sim min
                    </span>
                  </div>

                  <div>
                    <span className="field-label">Quick Step Forward</span>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {[1, 5, 15, 20, 60].map((m) => (
                        <button
                          key={m}
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={simMut.isPending || selectedTrain.simulation.phase === 'ARRIVED'}
                          onClick={() =>
                            simMut.mutate(() =>
                              opsApi.advanceSimulator(
                                selectedTrain.scheduleId,
                                m,
                                runScope(selectedTrain)
                              )
                            )
                          }
                        >
                          <FastForward size={13} /> +{m}m
                        </button>
                      ))}
                    </div>
                  </div>

                  <form onSubmit={handleAdvanceCustom} style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                    <div style={{ flex: 1 }}>
                      <label htmlFor="clock-custom-adv" className="field-label">
                        Custom Delta (0.1–300 sim min)
                      </label>
                      <input
                        id="clock-custom-adv"
                        type="number"
                        step="0.5"
                        min={0.1}
                        max={300}
                        className="input"
                        value={customAdvanceMin}
                        onChange={(e) => setCustomAdvanceMin(e.target.value)}
                      />
                    </div>
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={simMut.isPending || selectedTrain.simulation.phase === 'ARRIVED'}
                    >
                      Advance Clock
                    </button>
                  </form>
                </div>

                <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="card-header" style={{ marginBottom: 0 }}>
                    <span className="card-title">Corridor Clock Architecture Note</span>
                    <Clock size={15} color="var(--text-muted)" />
                  </div>
                  <p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                    The backend <code className="mono">trainSimulator</code> tracks clock state independently per schedule (<code className="mono">/api/operations/simulator/:scheduleId/*</code>). Fleet pause/reset controls dispatch synchronized commands per train without maintaining any client-side clock state.
                  </p>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-warning btn-sm"
                      disabled={simMut.isPending || fleetStats.running === 0}
                      onClick={handlePauseAll}
                    >
                      <Pause size={13} /> Pause All Active ({fleetStats.running})
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={simMut.isPending || trains.length === 0}
                      onClick={() => setConfirmResetTarget('all')}
                    >
                      <RotateCcw size={13} /> Reset All Schedules
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      {/* TAB 5: HISTORY */}
      {activeTab === 'history' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="card" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <History size={18} color="var(--accent)" />
              <span style={{ fontWeight: 700 }}>Simulation & Trigger Event History</span>
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <select
                aria-label="Filter history by train"
                className="select"
                style={{ width: 230 }}
                value={historyScheduleFilter}
                onChange={(e) => setHistoryScheduleFilter(e.target.value)}
              >
                <option value="ALL">All Corridor Schedules</option>
                {trains.map((t) => (
                  <option key={t.scheduleId} value={String(t.scheduleId)}>
                    #{t.trainNumber} {t.trainName}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter history by event type"
                className="select"
                style={{ width: 220 }}
                value={historyEventFilter}
                onChange={(e) => setHistoryEventFilter(e.target.value)}
              >
                <option value="ALL">All Event Types</option>
                <option value="BOARDING_STARTED">BOARDING_STARTED</option>
                <option value="TRAIN_DELAYED">TRAIN_DELAYED</option>
                <option value="DESTINATION_APPROACHING">DESTINATION_APPROACHING</option>
                <option value="JOURNEY_COMPLETED">JOURNEY_COMPLETED</option>
                <option value="PLATFORM_CHANGED">PLATFORM_CHANGED</option>
                <option value="PASSENGER_BOARDED">PASSENGER_BOARDED</option>
              </select>
            </div>
          </div>

          <div className="grid-2">
            {/* Persisted Backend Audit Trail */}
            <div className="card">
              <div className="card-header">
                <span className="card-title">
                  Persisted Backend Simulation Events ({eventsQuery.data?.events.length ?? 0})
                </span>
              </div>
              {eventsQuery.isLoading ? (
                <div className="skeleton" style={{ height: 260 }} />
              ) : !eventsQuery.data?.events.length ? (
                <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                  No persisted backend events match the active filter.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 420, overflowY: 'auto' }}>
                  {eventsQuery.data.events.map((ev) => (
                    <div
                      key={ev.id}
                      style={{
                        padding: '9px 11px',
                        borderRadius: 9,
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border-subtle)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 10,
                        fontSize: 12,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span className="mono" style={{ color: 'var(--accent)', fontWeight: 700 }}>
                            {ev.eventType}
                          </span>
                          <span className="mono" style={{ color: 'var(--text-primary)' }}>
                            #{ev.trainNumber}
                          </span>
                        </div>
                        <div className="mono" style={{ color: 'var(--text-muted)', fontSize: 11, marginTop: 3, overflowWrap: 'anywhere' }}>
                          {ev.triggeredBy} • {JSON.stringify(ev.payload)}
                        </div>
                      </div>
                      <span className="mono" style={{ color: 'var(--text-secondary)', fontSize: 11, whiteSpace: 'nowrap' }}>
                        {new Date(ev.createdAt).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Live Socket.IO Stream */}
            <div className="card">
              <div className="card-header">
                <span className="card-title">
                  Live Session WebSocket Stream ({recentLiveEvents.length})
                </span>
                <Radio size={16} color={isWsConnected ? 'var(--status-ontime)' : 'var(--status-delayed)'} />
              </div>
              {recentLiveEvents.length === 0 ? (
                <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                  Listening for live Socket.IO broadcasts from the backend simulation engine during this session.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 420, overflowY: 'auto' }}>
                  {recentLiveEvents.map((ev, idx) => (
                    <div
                      key={`${ev.eventType}-${ev.timestamp}-${idx}`}
                      style={{
                        padding: '9px 11px',
                        borderRadius: 9,
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border-subtle)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 10,
                        fontSize: 12,
                      }}
                    >
                      <div>
                        <div className="mono" style={{ color: 'var(--accent)', fontWeight: 700 }}>
                          {ev.eventType}
                        </div>
                        <div className="mono" style={{ color: 'var(--text-muted)', fontSize: 11, marginTop: 2 }}>
                          {ev.scheduleId ? `Schedule #${ev.scheduleId}` : 'Corridor Event'}
                        </div>
                      </div>
                      <span className="mono" style={{ color: 'var(--text-secondary)', fontSize: 11, whiteSpace: 'nowrap' }}>
                        {new Date(ev.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      <ConfirmModal
        open={confirmResetTarget !== null}
        title={confirmResetTarget === 'all' ? 'Confirm Fleet Simulation Reset' : 'Confirm Simulator Reset'}
        description={
          confirmResetTarget === 'all'
            ? `Reset all ${trains.length} corridor schedules back to 0% scheduled origin state and clear active simulated delays?`
            : selectedTrain
            ? `Reset Train #${selectedTrain.trainNumber} (${selectedTrain.trainName}) back to 0% scheduled origin state?`
            : ''
        }
        confirmLabel={confirmResetTarget === 'all' ? 'Reset All Schedules' : 'Reset Simulation'}
        variant="danger"
        loading={simMut.isPending}
        onConfirm={() => {
          if (confirmResetTarget === 'all') {
            handleResetAll();
          } else if (selectedTrain) {
            simMut.mutate(() =>
              opsApi.resetSimulator(selectedTrain.scheduleId, runScope(selectedTrain))
            );
          }
        }}
        onCancel={() => setConfirmResetTarget(null)}
      />
    </>
  );
};
