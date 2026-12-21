import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import React from 'react';
import { passengerApi } from '../../services/passengerApi';

export const PassengerNotificationsPage: React.FC = () => {
  const queryClient = useQueryClient();

  const notifsQuery = useQuery({
    queryKey: ['passenger', 'notifications'],
    queryFn: () => passengerApi.getNotifications(),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => passengerApi.markNotificationRead(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['passenger', 'notifications'] }),
  });

  const markAllMutation = useMutation({
    mutationFn: () => passengerApi.markAllNotificationsRead(),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['passenger', 'notifications'] }),
  });

  const notifications = notifsQuery.data?.notifications ?? [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 820 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <h1 style={{ fontSize: 24, fontWeight: 800, margin: 0 }}>Notifications & Alerts</h1>
        <button
          type="button"
          onClick={() => markAllMutation.mutate()}
          disabled={markAllMutation.isPending || notifications.length === 0}
          className="btn btn-secondary"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
        >
          <CheckCheck size={15} /> Mark All Read
        </button>
      </div>

      {notifications.length === 0 ? (
        <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-subtle)', borderRadius: 14, padding: 28, textAlign: 'center', color: 'var(--text-secondary)' }}>
          <Bell size={28} style={{ marginBottom: 8 }} />
          <div>No notifications yet. Booking confirmations and gate alerts will appear here.</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {notifications.map((n) => (
            <div
              key={n.id}
              style={{
                background: 'var(--bg-secondary)',
                border: n.isRead ? '1px solid var(--border-subtle)' : '1px solid rgba(107, 144, 113, 0.5)',
                borderRadius: 12,
                padding: 16,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{n.title}</div>
                <div style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 4 }}>{n.body}</div>
              </div>
              {!n.isRead && (
                <button type="button" onClick={() => markReadMutation.mutate(n.id)} className="btn btn-secondary" style={{ fontSize: 12 }}>
                  Mark Read
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
