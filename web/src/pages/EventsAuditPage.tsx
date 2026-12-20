import { useQuery } from '@tanstack/react-query';
import { Activity } from 'lucide-react';
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { StatusPill } from '../components/StatusPill';
import { opsApi } from '../services/apiClient';

export const EventsAuditPage: React.FC = () => {
  const navigate = useNavigate();
  const [eventType, setEventType] = useState('ALL');

  const { data, isLoading, error } = useQuery({
    queryKey: ['ops', 'events', { eventType }],
    queryFn: () => opsApi.getEvents({ eventType }),
    refetchInterval: 8000,
  });

  return (
    <>
      <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Activity size={18} color="var(--accent)" />
          <span style={{ fontWeight: 700 }}>Persisted Operational & Simulator Audit Trail</span>
        </div>
        <select
          className="select"
          style={{ width: 220 }}
          value={eventType}
          onChange={(e) => setEventType(e.target.value)}
        >
          <option value="ALL">All Event Types</option>
          <option value="PLATFORM_CHANGED">PLATFORM_CHANGED</option>
          <option value="BOARDING_STARTED">BOARDING_STARTED</option>
          <option value="PASSENGER_BOARDED">PASSENGER_BOARDED</option>
          <option value="TRAIN_DELAYED">TRAIN_DELAYED</option>
          <option value="DESTINATION_APPROACHING">DESTINATION_APPROACHING</option>
          <option value="JOURNEY_COMPLETED">JOURNEY_COMPLETED</option>
        </select>
      </div>

      <div className="card">
        {isLoading ? (
          <div className="skeleton" style={{ height: 280 }} />
        ) : error ? (
          <p style={{ color: 'var(--status-cancelled)' }}>{(error as Error).message}</p>
        ) : !data?.events.length ? (
          <p style={{ color: 'var(--text-secondary)' }}>No persisted audit events match this filter.</p>
        ) : (
          <div className="table-wrap">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>Event ID</th>
                  <th>Event Type</th>
                  <th>Train</th>
                  <th>Source / Operator</th>
                  <th>Payload</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {data.events.map((ev) => (
                  <tr
                    key={ev.id}
                    className="clickable"
                    onClick={() => navigate(`/trains/${ev.scheduleId}`)}
                  >
                    <td className="mono">#{ev.id}</td>
                    <td>
                      <StatusPill
                        label={ev.eventType}
                        tone={
                          ev.eventType.includes('DELAY')
                            ? 'delayed'
                            : ev.eventType.includes('BOARD')
                            ? 'boarding'
                            : ev.eventType.includes('COMPLETE')
                            ? 'completed'
                            : 'ontime'
                        }
                      />
                    </td>
                    <td>
                      <span className="mono" style={{ fontWeight: 700 }}>#{ev.trainNumber}</span>{' '}
                      <span style={{ color: 'var(--text-secondary)' }}>{ev.trainName}</span>
                    </td>
                    <td className="mono" style={{ fontSize: 12 }}>{ev.triggeredBy}</td>
                    <td className="mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      {JSON.stringify(ev.payload)}
                    </td>
                    <td className="mono" style={{ fontSize: 12 }}>
                      {new Date(ev.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
};
