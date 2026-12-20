import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Megaphone, Send } from 'lucide-react';
import React, { useState } from 'react';
import { StatusPill } from '../components/StatusPill';
import { useOperations } from '../context/OperationsContext';
import { opsApi } from '../services/apiClient';

export const AnnouncementsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { stations, pushToast } = useOperations();

  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [announcementType, setAnnouncementType] = useState('BOARDING_GATE');
  const [scheduleId, setScheduleId] = useState<string>('');
  const [stationCode, setStationCode] = useState<string>('');
  const [targetAudience, setTargetAudience] = useState('TRAIN_PASSENGERS');
  const [priority, setPriority] = useState<'NORMAL' | 'HIGH' | 'CRITICAL'>('HIGH');
  const [formError, setFormError] = useState<string | null>(null);

  const trainsQuery = useQuery({
    queryKey: ['ops', 'trains'],
    queryFn: () => opsApi.getTrains(),
  });

  const announcementsQuery = useQuery({
    queryKey: ['ops', 'announcements'],
    queryFn: () => opsApi.getAnnouncements(),
    refetchInterval: 10000,
  });

  const publishMut = useMutation({
    mutationFn: () =>
      opsApi.createAnnouncement({
        title: title.trim(),
        message: message.trim(),
        announcementType,
        scheduleId: scheduleId ? Number(scheduleId) : null,
        stationCode: stationCode || null,
        targetAudience,
        priority,
      }),
    onSuccess: (res) => {
      setTitle('');
      setMessage('');
      setFormError(null);
      void queryClient.invalidateQueries({ queryKey: ['ops', 'announcements'] });
      void queryClient.invalidateQueries({ queryKey: ['ops', 'events'] });
      pushToast({
        title: 'Announcement Published',
        description: `Delivered to ${res.announcement.deliveredCount} matching passenger booking(s).`,
        variant: 'success',
      });
    },
    onError: (err) => {
      const msg = (err as Error).message;
      setFormError(msg);
      pushToast({ title: 'Publish Failed', description: msg, variant: 'error' });
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (title.trim().length < 3) {
      setFormError('Announcement title must be at least 3 characters.');
      return;
    }
    if (message.trim().length < 5) {
      setFormError('Announcement message must be at least 5 characters.');
      return;
    }
    if (targetAudience === 'TRAIN_PASSENGERS' && !scheduleId && !stationCode) {
      setFormError('Select an associated train or station so unrelated passengers are not notified.');
      return;
    }
    publishMut.mutate();
  };

  return (
    <div className="grid-2">
      {/* Announcement Composer */}
      <div className="card card-elevated">
        <div className="card-header">
          <span className="card-title">Compose Targeted Passenger Alert</span>
          <Megaphone size={18} color="var(--accent)" />
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label htmlFor="ann-title" className="field-label">
              Announcement Title
            </label>
            <input
              id="ann-title"
              className="input"
              placeholder="e.g. Boarding Gate Open at Mumbai BKC"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="ann-msg" className="field-label">
              Passenger Message
            </label>
            <textarea
              id="ann-msg"
              className="textarea"
              rows={3}
              placeholder="Clear operational guidance for affected passengers…"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </div>

          <div className="grid-2" style={{ gap: 12 }}>
            <div>
              <label htmlFor="ann-type" className="field-label">
                Announcement Type
              </label>
              <select
                id="ann-type"
                className="select"
                value={announcementType}
                onChange={(e) => setAnnouncementType(e.target.value)}
              >
                <option value="PLATFORM_CHANGED">Platform Changed</option>
                <option value="TRAIN_DELAYED">Train Delayed</option>
                <option value="BOARDING_STARTED">Boarding Started</option>
                <option value="BOARDING_GATE">Boarding Gate Info</option>
                <option value="TRAIN_CANCELLED">Train Cancelled</option>
                <option value="DESTINATION_APPROACHING">Destination Approaching</option>
                <option value="GENERAL">General Operational</option>
              </select>
            </div>

            <div>
              <label htmlFor="ann-prio" className="field-label">
                Priority
              </label>
              <select
                id="ann-prio"
                className="select"
                value={priority}
                onChange={(e) => setPriority(e.target.value as typeof priority)}
              >
                <option value="NORMAL">NORMAL</option>
                <option value="HIGH">HIGH</option>
                <option value="CRITICAL">CRITICAL</option>
              </select>
            </div>
          </div>

          <div className="grid-2" style={{ gap: 12 }}>
            <div>
              <label htmlFor="ann-train" className="field-label">
                Associated Train
              </label>
              <select
                id="ann-train"
                className="select"
                value={scheduleId}
                onChange={(e) => setScheduleId(e.target.value)}
              >
                <option value="">Select Train…</option>
                {(trainsQuery.data?.trains ?? []).map((t) => (
                  <option key={t.scheduleId} value={t.scheduleId}>
                    #{t.trainNumber} {t.trainName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="ann-station" className="field-label">
                Station (Optional)
              </label>
              <select
                id="ann-station"
                className="select"
                value={stationCode}
                onChange={(e) => setStationCode(e.target.value)}
              >
                <option value="">All Stops on Selected Train</option>
                {stations.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="ann-target" className="field-label">
              Target Audience Rule
            </label>
            <select
              id="ann-target"
              className="select"
              value={targetAudience}
              onChange={(e) => setTargetAudience(e.target.value)}
            >
              <option value="TRAIN_PASSENGERS">Passengers Booked on Selected Train</option>
              <option value="STATION_PASSENGERS">Passengers Departing/Arriving at Station</option>
              <option value="PLATFORM_AFFECTED">Passengers Affected by Platform Change</option>
              <option value="DELAY_AFFECTED">Passengers on Delayed Trains Only</option>
            </select>
          </div>

          {formError ? (
            <div style={{ color: 'var(--status-cancelled)', fontSize: 13 }}>{formError}</div>
          ) : null}

          <button type="submit" className="btn btn-primary" disabled={publishMut.isPending}>
            <Send size={15} /> {publishMut.isPending ? 'Dispatching…' : 'Publish Targeted Alert'}
          </button>
        </form>
      </div>

      {/* Persisted Announcement History */}
      <div className="card">
        <div className="card-header">
          <span className="card-title">Published Operational Announcements</span>
          <span className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {announcementsQuery.data?.announcements.length ?? 0} total
          </span>
        </div>

        {announcementsQuery.isLoading ? (
          <div className="skeleton" style={{ height: 260 }} />
        ) : !announcementsQuery.data?.announcements.length ? (
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>
            No targeted announcements have been issued yet.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {announcementsQuery.data.announcements.map((a) => (
              <div
                key={a.id}
                style={{
                  padding: 12,
                  borderRadius: 10,
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <strong style={{ fontSize: 14 }}>{a.title}</strong>
                  <StatusPill
                    label={a.priority}
                    tone={a.priority === 'CRITICAL' ? 'cancelled' : a.priority === 'HIGH' ? 'delayed' : 'boarding'}
                  />
                </div>
                <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{a.message}</p>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--text-muted)' }}>
                  <span>
                    {a.announcementType} • {a.trainNumber ? `Train #${a.trainNumber}` : 'Corridor'}{' '}
                    {a.stationCode ? `• ${a.stationCode}` : ''}
                  </span>
                  <span className="mono" style={{ color: 'var(--accent)' }}>
                    Delivered: {a.deliveredCount} pax • {new Date(a.createdAt).toLocaleTimeString()}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
