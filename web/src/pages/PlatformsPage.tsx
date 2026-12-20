import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Split } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ConfirmModal } from '../components/ConfirmModal';
import { StatusPill, toneFromSim } from '../components/StatusPill';
import { useOperations } from '../context/OperationsContext';
import { opsApi } from '../services/apiClient';

export const PlatformsPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { stations, stationsLoading, stationsError, refetchStations, pushToast } = useOperations();

  const initialStation = searchParams.get('station')?.toUpperCase() || stations[0]?.code || 'MUM';
  const [stationCode, setStationCode] = useState(initialStation);
  const [selectedScheduleId, setSelectedScheduleId] = useState<number>(0);
  const [newPlatform, setNewPlatform] = useState<number>(2);
  const [newGate, setNewGate] = useState<string>('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const param = searchParams.get('station')?.toUpperCase();
    if (param && param !== stationCode) {
      setStationCode(param);
      setNewGate('');
    }
  }, [searchParams, stationCode]);

  useEffect(() => {
    if (stations.length > 0 && !stations.some((s) => s.code === stationCode)) {
      const fallbackCode = stations[0].code;
      setStationCode(fallbackCode);
      setSearchParams({ station: fallbackCode }, { replace: true });
    }
  }, [stations, stationCode, setSearchParams]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['ops', 'platforms', stationCode],
    queryFn: () => opsApi.getPlatforms(stationCode),
    refetchInterval: 8000,
  });

  const { data: navEdgesData } = useQuery({
    queryKey: ['ops', 'nav-edges', stationCode],
    queryFn: () => opsApi.getStationNavigationEdges(stationCode),
  });

  const edgeToggleMutation = useMutation({
    mutationFn: (vars: { edgeId: number; close: boolean }) =>
      opsApi.updateNavigationEdge(vars.edgeId, {
        isTemporarilyClosed: vars.close,
        closureReason: vars.close ? 'Operations control passage closure' : null,
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['ops', 'nav-edges', stationCode] });
      pushToast({
        title: res.edge.isTemporarilyClosed ? 'Passage Closed' : 'Passage Reopened',
        description: `${res.edge.edgeCode} updated for ${stationCode} passenger routing.`,
        variant: 'info',
      });
    },
  });

  useEffect(() => {
    if (data?.stationTrains?.length) {
      setSelectedScheduleId((prev) =>
        data.stationTrains.some((t) => t.scheduleId === prev)
          ? prev
          : data.stationTrains[0].scheduleId
      );
    }
  }, [data?.stationTrains]);

  const selectedTrain = data?.stationTrains.find((t) => t.scheduleId === selectedScheduleId);
  const selectedTrainId = selectedTrain?.scheduleId;
  const selectedTrainPlatform = selectedTrain?.platformNumber;
  const stationPlatformCount = data?.station?.platformCount;

  useEffect(() => {
    const maxPf = stationPlatformCount ?? 4;
    if (selectedTrainPlatform !== undefined) {
      setNewPlatform((prev) => {
        if (prev >= 1 && prev <= maxPf && prev !== selectedTrainPlatform) {
          return prev;
        }
        return selectedTrainPlatform === 1 && maxPf >= 2 ? 2 : 1;
      });
    } else {
      setNewPlatform((prev) => (prev > maxPf || prev < 1 ? 1 : prev));
    }
  }, [stationCode, stationPlatformCount, selectedTrainId, selectedTrainPlatform]);

  const assignMutation = useMutation({
    mutationFn: () =>
      opsApi.assignPlatform({
        scheduleId: selectedScheduleId,
        stationCode,
        newPlatform,
        newGate: newGate.trim() || undefined,
        runDate: data?.runDate,
        runMode: data?.runMode,
        trainRunId: selectedTrain?.trainRunId,
      }),
    onSuccess: (res) => {
      setConfirmOpen(false);
      setFormError(null);
      void queryClient.invalidateQueries({ queryKey: ['ops'] });
      pushToast({
        title: `Platform Changed → PF ${res.newPlatform}`,
        description: `Gate ${res.newGate} synced to passenger tickets, navigation, and notifications.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setConfirmOpen(false);
      const msg = (err as Error).message;
      setFormError(msg);
      pushToast({
        title: 'Platform Assignment Rejected',
        description: msg,
        variant: 'error',
      });
    },
  });

  const handleOpenConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!selectedScheduleId || !selectedTrain) {
      setFormError('Select a train stopping at this station.');
      return;
    }
    if (selectedTrain.platformNumber === newPlatform) {
      setFormError(`Train ${selectedTrain.trainNumber} is already assigned to Platform ${newPlatform}.`);
      return;
    }
    setConfirmOpen(true);
  };

  return (
    <>
      <div className="ops-command-strip">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: '1 1 420px' }}>
          <div className="corridor-eyebrow">
            <span className="corridor-eyebrow-bar" />
            <span>STATION PLATFORM & GATE DISPATCH</span>
          </div>
          <h2 style={{ fontSize: 21, fontWeight: 800 }}>
            {stations.find((s) => s.code === stationCode)?.name ?? stationCode} Terminal Control
          </h2>
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>
            Changes sync immediately to Passenger Digital Tickets, Station Navigation & Boarding Alerts.
          </p>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="field-label" style={{ marginBottom: 2 }}>Active Hub</div>
          <div className="mono" style={{ fontSize: 20, fontWeight: 800, color: 'var(--primary)' }}>
            {stationCode}
          </div>
        </div>
      </div>

      {/* Station Selector Bar */}
      <div
        className="card"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 14,
        }}
      >
        <div>
          <span className="field-label" style={{ marginBottom: 4 }}>
            Select MAHSR Corridor Station ({stations.length} Stations)
          </span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <select
              aria-label="Select MAHSR Corridor Station"
              className="select"
              style={{ width: 280 }}
              value={stationCode}
              disabled={stations.length === 0 && !data?.station}
              onChange={(e) => {
                const code = e.target.value;
                setStationCode(code);
                setSearchParams({ station: code });
                setNewGate('');
                setFormError(null);
              }}
            >
              {stations.length > 0 ? (
                stations.map((st) => (
                  <option key={st.code} value={st.code}>
                    {String(st.sequenceOrder).padStart(2, '0')} — {st.name} ({st.code})
                  </option>
                ))
              ) : data?.station ? (
                <option value={data.station.code}>
                  {data.station.name} ({data.station.code})
                </option>
              ) : (
                <option value="">
                  {stationsLoading ? 'Loading MAHSR stations…' : 'No stations loaded'}
                </option>
              )}
            </select>
            {stations.length === 0 ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={refetchStations}
                disabled={stationsLoading}
              >
                {stationsLoading ? 'Loading…' : stationsError ? 'Retry Stations' : 'Reload'}
              </button>
            ) : null}
          </div>
        </div>

        {data?.station ? (
          <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Station Type</div>
              <div style={{ fontWeight: 700 }}>
                {data.station.isUnderground ? 'Underground Terminus' : 'Elevated Viaduct'}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Platforms</div>
              <div className="mono" style={{ fontWeight: 700, color: 'var(--accent)' }}>
                {data.station.platformCount} Active
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {/* Platform Cards Grid */}
      {isLoading ? (
        <div className="grid-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="skeleton" style={{ height: 170 }} />
          ))}
        </div>
      ) : error ? (
        <div className="card" style={{ color: 'var(--status-cancelled)' }}>
          {(error as Error).message}
        </div>
      ) : (
        <div className="grid-3">
          {data?.platforms.map((pf) => {
            const active = pf.activeTrain;
            return (
              <div
                key={pf.id}
                className="card"
                style={{
                  borderColor: active ? 'var(--accent-border)' : 'var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Split size={18} color="var(--accent)" />
                    <span style={{ fontSize: 18, fontWeight: 800 }}>Platform {pf.platformNumber}</span>
                  </div>
                  <span className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {pf.boardingGate}
                  </span>
                </div>

                {active ? (
                  <>
                    <div className="sub-surface">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span className="mono" style={{ fontWeight: 700, color: 'var(--primary)' }}>
                          #{active.trainNumber}
                        </span>
                        <StatusPill
                          label={active.boardingStatus}
                          tone={toneFromSim(active.phase, active.delayMinutes, active.boardingStatus)}
                        />
                      </div>
                      <div style={{ fontSize: 13, fontWeight: 600, marginTop: 4 }}>{active.trainName}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                        Gate {active.gate} • Dep {active.departureTime} • {active.bookingCount} booking(s)
                      </div>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--text-muted)' }}>
                      <span>Scheduled trains on PF {pf.platformNumber}:</span>
                      <span className="mono">{pf.assignedTrains.length}</span>
                    </div>
                  </>
                ) : (
                  <div style={{ padding: '18px 0', color: 'var(--text-muted)', fontSize: 13 }}>
                    No trains currently assigned to Platform {pf.platformNumber}. Ready for reassignment.
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Platform Reassignment Form */}
      <div className="card card-elevated">
        <div className="card-header">
          <span className="card-title">Reassign Train Platform (Real-Time Passenger Sync)</span>
          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            Persists to PostgreSQL, checks headway conflicts, emits PLATFORM_CHANGED & updates mobile tickets
          </span>
        </div>

        <form onSubmit={handleOpenConfirm} className="grid-3" style={{ alignItems: 'end' }}>
          <div>
            <label htmlFor="pf-train" className="field-label">
              Train at {data?.station.name || stationCode}
            </label>
            <select
              id="pf-train"
              className="select"
              value={selectedScheduleId}
              onChange={(e) => {
                setSelectedScheduleId(Number(e.target.value));
                setFormError(null);
              }}
            >
              {(data?.stationTrains ?? []).map((t) => (
                <option key={t.scheduleId} value={t.scheduleId}>
                  #{t.trainNumber} {t.trainName} (Cur: PF {t.platformNumber} • Dep {t.departureTime})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="pf-new" className="field-label">
              Target Platform (1–{data?.station.platformCount ?? 4})
            </label>
            <select
              id="pf-new"
              className="select"
              value={newPlatform}
              onChange={(e) => {
                setNewPlatform(Number(e.target.value));
                setFormError(null);
              }}
            >
              {Array.from({ length: data?.station.platformCount ?? 4 }, (_, i) => i + 1).map((num) => (
                <option key={num} value={num}>
                  Platform {num}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="pf-gate" className="field-label">
              Boarding Gate Override (Optional)
            </label>
            <div style={{ display: 'flex', gap: 10 }}>
              <input
                id="pf-gate"
                className="input"
                placeholder={`${data?.station.gatePrefix || 'G'}-${newPlatform}`}
                value={newGate}
                onChange={(e) => setNewGate(e.target.value)}
              />
              <button type="submit" className="btn btn-primary" style={{ whiteSpace: 'nowrap' }}>
                <CheckCircle2 size={15} /> Reassign
              </button>
            </div>
          </div>
        </form>

        {formError ? (
          <div
            role="alert"
            style={{
              marginTop: 14,
              padding: '10px 12px',
              borderRadius: 8,
              background: 'var(--status-cancelled-bg)',
              border: '1px solid var(--status-cancelled-border)',
              color: 'var(--status-cancelled)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 13,
            }}
          >
            <AlertCircle size={16} />
            <span>{formError}</span>
          </div>
        ) : null}
      </div>

      <ConfirmModal
        open={confirmOpen}
        title="Confirm Platform Reassignment"
        description={
          selectedTrain
            ? `Reassign Train #${selectedTrain.trainNumber} (${selectedTrain.trainName}) at ${data?.station.name} from Platform ${selectedTrain.platformNumber} to Platform ${newPlatform}? All affected passengers will receive an immediate PLATFORM_CHANGED notification and updated station navigation.`
            : ''
        }
        confirmLabel="Confirm Platform Change"
        variant="warning"
        loading={assignMutation.isPending}
        onConfirm={() => assignMutation.mutate()}
        onCancel={() => setConfirmOpen(false)}
      />

      {/* Station Navigation Passages & Gate Closure Controls (3A) */}
      <div className="card" style={{ marginTop: 18 }}>
        <div className="card-header">
          <span className="card-title">
            Station Concourse & Gate Edges ({stationCode})
          </span>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Toggle temporary passage closures to trigger dynamic Dijkstra rerouting
          </span>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          {(navEdgesData?.edges ?? [])
            .filter(
              (e) =>
                e.transitionType === 'ESCALATOR' ||
                e.transitionType === 'STAIRS' ||
                e.transitionType === 'ELEVATOR' ||
                e.transitionType === 'GATE_CHANNEL'
            )
            .slice(0, 12)
            .map((edge) => (
              <div
                key={edge.id}
                style={{
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 8,
                  padding: '8px 12px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  background: edge.isTemporarilyClosed
                    ? 'var(--status-cancelled-bg)'
                    : 'var(--bg-secondary)',
                }}
              >
                <div>
                  <div className="mono" style={{ fontSize: 12, fontWeight: 700 }}>
                    {edge.edgeCode}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    {edge.transitionType} · {edge.traversalSeconds}s ·{' '}
                    {edge.isStepFree ? 'Step-Free' : 'Stepped'}
                  </div>
                </div>
                <button
                  type="button"
                  className={`btn btn-sm ${
                    edge.isTemporarilyClosed ? 'btn-primary' : 'btn-danger'
                  }`}
                  disabled={edgeToggleMutation.isPending}
                  onClick={() =>
                    edgeToggleMutation.mutate({
                      edgeId: edge.id,
                      close: !edge.isTemporarilyClosed,
                    })
                  }
                >
                  {edge.isTemporarilyClosed ? 'Reopen' : 'Close'}
                </button>
              </div>
            ))}
        </div>
      </div>
    </>
  );
};
