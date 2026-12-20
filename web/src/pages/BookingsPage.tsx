import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import React, { useState } from 'react';
import { StatusPill, toneFromJourneyState } from '../components/StatusPill';
import { useOperations } from '../context/OperationsContext';
import { opsApi } from '../services/apiClient';

export const BookingsPage: React.FC = () => {
  const { stations } = useOperations();
  const [search, setSearch] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('q') ?? '';
  });
  const [scheduleId, setScheduleId] = useState('ALL');
  const [journeyState, setJourneyState] = useState('ALL');
  const [boardingStatus, setBoardingStatus] = useState('ALL');
  const [originCode, setOriginCode] = useState('ALL');
  const [destinationCode, setDestinationCode] = useState('ALL');
  const [sortBy, setSortBy] = useState('created_at');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [page, setPage] = useState(1);
  const [detailId, setDetailId] = useState<string | null>(null);

  const trainsQuery = useQuery({
    queryKey: ['ops', 'trains'],
    queryFn: () => opsApi.getTrains(),
  });

  const { data, isLoading, error } = useQuery({
    queryKey: [
      'ops',
      'bookings',
      { search, scheduleId, journeyState, boardingStatus, originCode, destinationCode, sortBy, sortDir, page },
    ],
    queryFn: () =>
      opsApi.getBookings({
        q: search.trim() || undefined,
        scheduleId,
        journeyState,
        boardingStatus,
        originCode,
        destinationCode,
        sortBy,
        sortDir,
        page,
        limit: 15,
      }),
    refetchInterval: 10000,
  });

  const detailQuery = useQuery({
    queryKey: ['ops', 'booking-detail', detailId],
    queryFn: () => opsApi.getBookingDetail(detailId!),
    enabled: Boolean(detailId),
  });

  const detail = detailQuery.data?.booking as Record<string, unknown> | undefined;

  return (
    <>
      <div className="card" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 240px' }}>
          <Search
            size={15}
            color="var(--text-muted)"
            style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }}
          />
          <input
            className="input"
            style={{ paddingLeft: 36 }}
            placeholder="Search by booking ref (e.g. MH...) or passenger name…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>

        <select
          className="select"
          style={{ width: 155 }}
          value={scheduleId}
          onChange={(e) => {
            setScheduleId(e.target.value);
            setPage(1);
          }}
        >
          <option value="ALL">All Trains</option>
          {(trainsQuery.data?.trains ?? []).map((t) => (
            <option key={t.scheduleId} value={String(t.scheduleId)}>
              #{t.trainNumber} ({t.originCode}→{t.destinationCode})
            </option>
          ))}
        </select>

        <select
          className="select"
          style={{ width: 165 }}
          value={journeyState}
          onChange={(e) => {
            setJourneyState(e.target.value);
            setPage(1);
          }}
        >
          <option value="ALL">All Journey States</option>
          <option value="BOOKED">BOOKED</option>
          <option value="AT_STATION">AT_STATION</option>
          <option value="BOARDING">BOARDING</option>
          <option value="ONBOARD">ONBOARD</option>
          <option value="ARRIVING">ARRIVING</option>
          <option value="COMPLETED">COMPLETED</option>
          <option value="CANCELLED">CANCELLED</option>
        </select>

        <select
          className="select"
          style={{ width: 160 }}
          value={boardingStatus}
          onChange={(e) => {
            setBoardingStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="ALL">All Boarding</option>
          <option value="NOT_STARTED">NOT_STARTED</option>
          <option value="OPEN">OPEN</option>
          <option value="COMPLETED">COMPLETED</option>
        </select>

        <select
          className="select"
          style={{ width: 130 }}
          value={originCode}
          onChange={(e) => {
            setOriginCode(e.target.value);
            setPage(1);
          }}
        >
          <option value="ALL">Any Origin</option>
          {stations.map((s) => (
            <option key={s.code} value={s.code}>
              From {s.code}
            </option>
          ))}
        </select>

        <select
          className="select"
          style={{ width: 125 }}
          value={destinationCode}
          onChange={(e) => {
            setDestinationCode(e.target.value);
            setPage(1);
          }}
        >
          <option value="ALL">Any Dest</option>
          {stations.map((s) => (
            <option key={s.code} value={s.code}>
              To {s.code}
            </option>
          ))}
        </select>

        <select
          className="select"
          style={{ width: 170 }}
          value={`${sortBy}:${sortDir}`}
          onChange={(e) => {
            const [col, dir] = e.target.value.split(':');
            setSortBy(col);
            setSortDir(dir as 'asc' | 'desc');
            setPage(1);
          }}
        >
          <option value="created_at:desc">Sort: Newest First</option>
          <option value="created_at:asc">Sort: Oldest First</option>
          <option value="travel_date:asc">Sort: Travel Date ↑</option>
          <option value="booking_ref:asc">Sort: Booking Ref A–Z</option>
          <option value="journey_state:asc">Sort: Journey State</option>
        </select>
      </div>

      <div className="card">
        <div className="card-header">
          <span className="card-title">
            Passenger Bookings ({data?.pagination.total ?? 0})
          </span>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            PII Protected • Click a booking row to view ticket, history & boarding audit
          </span>
        </div>

        {isLoading ? (
          <div className="skeleton" style={{ height: 280 }} />
        ) : error ? (
          <p style={{ color: 'var(--status-cancelled)' }}>{(error as Error).message}</p>
        ) : !data?.bookings.length ? (
          <p style={{ color: 'var(--text-secondary)' }}>No passenger bookings match these filters.</p>
        ) : (
          <>
            <div className="table-wrap">
              <table className="ops-table">
                <thead>
                  <tr>
                    <th>Booking Ref</th>
                    <th>Passenger(s)</th>
                    <th>Train</th>
                    <th>Corridor</th>
                    <th>Date</th>
                    <th>Coach / Seat</th>
                    <th>Platform</th>
                    <th>Journey State</th>
                    <th>Boarding</th>
                  </tr>
                </thead>
                <tbody>
                  {data.bookings.map((b) => (
                    <tr
                      key={b.id}
                      className="clickable"
                      onClick={() => setDetailId(b.id)}
                    >
                      <td className="mono" style={{ fontWeight: 700, color: 'var(--accent)' }}>
                        {b.bookingRef}
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>
                          {b.passengers[0]?.fullName || 'Passenger'}
                          {b.passengers.length > 1 ? ` +${b.passengers.length - 1}` : ''}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          ID ****{b.passengers[0]?.idLast4 || '0000'}
                        </div>
                      </td>
                      <td className="mono">#{b.trainNumber}</td>
                      <td>{b.originCode} → {b.destinationCode}</td>
                      <td className="mono">{b.travelDate}</td>
                      <td className="mono">
                        {b.passengers.map((p) => `${p.coachCode}-${p.seatNumber}`).join(', ')}
                      </td>
                      <td className="mono">PF {b.assignedPlatform}</td>
                      <td>
                        <StatusPill
                          label={b.journeyState}
                          tone={toneFromJourneyState(b.journeyState)}
                        />
                      </td>
                      <td>
                        <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                          {b.boardingStatus}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginTop: 14,
              }}
            >
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Page {data.pagination.page} of {data.pagination.totalPages}
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft size={15} /> Prev
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={page >= data.pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next <ChevronRight size={15} />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Booking Detail Modal Drawer */}
      {detailId ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-panel" style={{ maxWidth: 620, maxHeight: '88vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ fontSize: 17, fontWeight: 800 }}>
                Booking Detail {detail ? `• ${String(detail.bookingRef)}` : ''}
              </h3>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setDetailId(null)}
              >
                <X size={15} />
              </button>
            </div>

            {detailQuery.isLoading || !detail ? (
              <div className="skeleton" style={{ height: 220 }} />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 15 }}>
                      Train #{String(detail.trainNumber)} • {String(detail.trainName)}
                    </div>
                    <div style={{ color: 'var(--text-secondary)' }}>
                      {String(detail.originName)} ({String(detail.departureTime)}) → {String(detail.destinationName)} ({String(detail.arrivalTime)})
                    </div>
                  </div>
                  <StatusPill
                    label={String(detail.journeyState)}
                    tone={toneFromJourneyState(String(detail.journeyState))}
                  />
                </div>

                <div className="sub-surface">
                  <div style={{ fontWeight: 700, marginBottom: 6 }}>Assigned Platform & Ticket</div>
                  <div>
                    Platform {String(detail.assignedPlatform)} • Gate {String(detail.boardingGate)} • Fare ₹{String(detail.totalFareInr)}
                  </div>
                  {detail.ticket ? (
                    <div className="mono" style={{ marginTop: 4, color: 'var(--primary)', fontWeight: 600, fontSize: 12 }}>
                      Ticket: {String((detail.ticket as Record<string, unknown>).ticketCode)} (
                      {String((detail.ticket as Record<string, unknown>).status)})
                    </div>
                  ) : null}
                </div>

                <div className="sub-surface">
                  <div style={{ fontWeight: 700, marginBottom: 6 }}>Passengers (Masked PII)</div>
                  {((detail.passengers as Array<Record<string, unknown>>) ?? []).map((p) => (
                    <div
                      key={String(p.id)}
                      style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0' }}
                    >
                      <span>
                        {String(p.fullName)} ({String(p.age)}y, {String(p.gender)} • ID ****{String(p.idLast4)})
                      </span>
                      <span className="mono" style={{ color: 'var(--primary)', fontWeight: 700 }}>
                        {String(p.coachCode)} / {String(p.seatNumber)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="sub-surface">
                  <div style={{ fontWeight: 700, marginBottom: 6 }}>Journey State Audit Trail</div>
                  {((detail.journeyHistory as Array<Record<string, unknown>>) ?? []).map((h, i) => (
                    <div key={i} style={{ fontSize: 12, padding: '4px 0', color: 'var(--text-secondary)' }}>
                      <span className="mono" style={{ color: 'var(--primary)', fontWeight: 600 }}>
                        {h.from_state ? `${String(h.from_state)} → ` : ''}
                        {String(h.to_state)}
                      </span>{' '}
                      • {String(h.reason)} ({String(h.triggered_by)})
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
};
