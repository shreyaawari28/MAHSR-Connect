import { AlertTriangle, X } from 'lucide-react';
import React from 'react';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  variant?: 'primary' | 'danger' | 'warning';
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: React.ReactNode;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  variant = 'primary',
  loading = false,
  onConfirm,
  onCancel,
  children,
}) => {
  if (!open) return null;

  const btnClass =
    variant === 'danger'
      ? 'btn btn-danger'
      : variant === 'warning'
      ? 'btn btn-warning'
      : 'btn btn-primary';

  const badgeStyle =
    variant === 'danger'
      ? { background: 'var(--status-cancelled-bg)', color: 'var(--status-cancelled)' }
      : variant === 'warning'
      ? { background: 'var(--status-delayed-bg)', color: 'var(--status-delayed)' }
      : { background: 'var(--surface-tint)', color: 'var(--primary)' };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
      <div className="modal-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              style={{
                width: 34,
                height: 34,
                borderRadius: 'var(--radius-sm)',
                display: 'grid',
                placeItems: 'center',
                flexShrink: 0,
                ...badgeStyle,
              }}
            >
              <AlertTriangle size={18} />
            </span>
            <h3 id="confirm-title" style={{ fontSize: 16, fontWeight: 700, fontFamily: 'var(--font-heading)' }}>
              {title}
            </h3>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onCancel}
            disabled={loading}
            aria-label="Close modal"
          >
            <X size={15} />
          </button>
        </div>

        <p style={{ fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.55, marginBottom: 16 }}>
          {description}
        </p>

        {children ? <div style={{ marginBottom: 16 }}>{children}</div> : null}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={loading}>
            Cancel
          </button>
          <button type="button" className={btnClass} onClick={onConfirm} disabled={loading}>
            {loading ? 'Processing…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
