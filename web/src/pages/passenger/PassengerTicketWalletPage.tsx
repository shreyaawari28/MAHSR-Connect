import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Compass, Download, Printer, Share2, XCircle } from 'lucide-react';
import QRCode from 'qrcode';
import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { usePassenger } from '../../context/PassengerContext';
import { passengerApi } from '../../services/passengerApi';

export const PassengerTicketWalletPage: React.FC = () => {
  const { bookingId } = useParams<{ bookingId: string }>();
  const queryClient = useQueryClient();
  const { pushToast } = usePassenger();
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [shareUrl, setShareUrl] = useState<string | null>(null);

  const bookingQuery = useQuery({
    queryKey: ['passenger', 'booking', bookingId],
    queryFn: () => passengerApi.getBooking(bookingId!),
    enabled: Boolean(bookingId),
  });

  const booking = bookingQuery.data?.booking ?? null;

  useEffect(() => {
    const payload = booking?.ticket?.qrPayload;
    if (!payload) {
      setQrDataUrl('');
      return;
    }
    void QRCode.toDataURL(payload, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 320,
      color: { dark: '#0f172a', light: '#ffffff' },
    }).then(setQrDataUrl);
  }, [booking?.ticket?.qrPayload]);

  const cancelMutation = useMutation({
    mutationFn: () => passengerApi.cancelBooking(bookingId!),
    onSuccess: () => {
      pushToast({ title: 'Booking Cancelled', description: 'Your seats have been released.', variant: 'info' });
      void queryClient.invalidateQueries({ queryKey: ['passenger'] });
    },
    onError: (err: Error) => {
      pushToast({ title: 'Cancellation Failed', description: err.message, variant: 'error' });
    },
  });

  const shareMutation = useMutation({
    mutationFn: () => passengerApi.createShareLink(bookingId!),
    onSuccess: async (res) => {
      setShareUrl(res.shareLink.shareUrl);
      try {
        await navigator.clipboard.writeText(res.shareLink.shareUrl);
        pushToast({ title: 'Tracking Link Copied', description: 'Share URL copied to clipboard.', variant: 'success' });
      } catch {
        pushToast({ title: 'Share Link Created', description: res.shareLink.shareUrl, variant: 'success' });
      }
    },
  });

  if (bookingQuery.isLoading) return <div>Loading digital ticket…</div>;
  if (!booking) return <div>Booking not found.</div>;

  const canCancel = ['BOOKED', 'AT_STATION', 'BOARDING'].includes(booking.journeyState);

  const downloadQr = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `PRAVAHA-${booking.bookingRef}.png`;
    a.click();
  };

  return (
    <div style={{ maxWidth: 720, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div style={{ fontSize: 12, color: '#8fd19e', fontWeight: 700 }}>DIGITAL QR PASS</div>
          <h1 style={{ fontSize: 24, fontWeight: 800, margin: '4px 0 0' }}>{booking.bookingRef}</h1>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" onClick={downloadQr} disabled={!qrDataUrl} className="btn btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Download size={15} /> Download QR
          </button>
          <button type="button" onClick={() => window.print()} className="btn btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Printer size={15} /> Print
          </button>
        </div>
      </div>

      <div style={{ background: '#ffffff', color: '#0f172a', borderRadius: 16, padding: 24, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 24, alignItems: 'center' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#375534', textTransform: 'uppercase' }}>
            PRAVAHA High-Speed Rail • {booking.journeyState}
          </div>
          <div style={{ fontSize: 24, fontWeight: 900 }}>
            {booking.origin.code} → {booking.destination.code}
          </div>
          <div style={{ fontSize: 14, color: '#334155' }}>
            <strong>Train:</strong> {booking.trainNumber} {booking.trainName}
          </div>
          <div style={{ fontSize: 14, color: '#334155' }}>
            <strong>Date:</strong> {booking.travelDate} • <strong>Departs:</strong> {booking.origin.departureTime}
          </div>
          <div style={{ fontSize: 14, color: '#334155' }}>
            <strong>Platform:</strong> {booking.assignedPlatform} • <strong>Gate:</strong> {booking.boardingGate}
          </div>
          <div style={{ fontSize: 14, color: '#334155' }}>
            <strong>Class:</strong> {booking.coachClass} • <strong>Seats:</strong> {booking.passengers.map((p) => `${p.coachCode}-${p.seatNumber}`).join(', ')}
          </div>
          <div style={{ fontSize: 13, color: '#475569' }}>
            <strong>Passengers:</strong> {booking.passengers.map((p) => p.fullName).join(', ')}
          </div>
          <div style={{ fontSize: 12, color: '#64748b', wordBreak: 'break-all' }}>
            Ticket: {booking.ticket?.ticketCode} ({booking.ticket?.status})
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
          {qrDataUrl ? (
            <img src={qrDataUrl} alt={`Signed QR Ticket for ${booking.bookingRef}`} style={{ width: 220, height: 220, border: '1px solid #e2e8f0', borderRadius: 10 }} />
          ) : (
            <div style={{ width: 220, height: 220, display: 'grid', placeItems: 'center', background: '#f1f5f9', borderRadius: 10 }}>
              Generating QR…
            </div>
          )}
          <div style={{ fontSize: 11.5, color: '#475569', textAlign: 'center' }}>
            Present at gate scanner or download PNG
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <Link to={`/passenger/journey/${booking.id}`} className="btn btn-primary" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Compass size={16} /> Live Journey Tracking
        </Link>
        <button type="button" onClick={() => shareMutation.mutate()} disabled={shareMutation.isPending} className="btn btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Share2 size={16} /> Share Live Trip
        </button>
        {canCancel && (
          <button
            type="button"
            onClick={() => cancelMutation.mutate()}
            disabled={cancelMutation.isPending}
            className="btn btn-secondary"
            style={{ color: '#fca5a5', borderColor: 'rgba(239, 68, 68, 0.45)', display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <XCircle size={16} /> {cancelMutation.isPending ? 'Cancelling…' : 'Cancel Booking'}
          </button>
        )}
      </div>

      {shareUrl && (
        <div style={{ padding: 12, borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border-subtle)', fontSize: 13 }}>
          Public Tracking Link: <a href={shareUrl} style={{ color: '#8fd19e' }}>{shareUrl}</a>
        </div>
      )}
    </div>
  );
};
