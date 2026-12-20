import { Router } from 'express';

const router = Router();

router.get('/', (_req, res) => {
  res.json({
    service: 'PRAVAHA Backend API',
    version: '1.0.0',
    corridor: 'Mumbai–Ahmedabad High-Speed Rail (12 Official Stations)',
    realtimeEvents: [
      'TRAIN_POSITION_UPDATED',
      'TRAIN_DELAYED',
      'PLATFORM_CHANGED',
      'BOARDING_STARTED',
      'PASSENGER_BOARDED',
      'DESTINATION_APPROACHING',
      'JOURNEY_COMPLETED',
      'OPERATIONAL_ANNOUNCEMENT',
    ],
    endpoints: {
      health: 'GET /health',
      auth: [
        'POST /api/auth/register',
        'POST /api/auth/login',
        'POST /api/auth/guest',
        'GET /api/auth/otp/status',
        'POST /api/auth/otp/request',
        'POST /api/auth/otp/verify',
        'GET /api/auth/firebase/status',
        'POST /api/auth/firebase-phone',
        'GET /api/auth/me',
        'PATCH /api/auth/preferences',
      ],
      stations: ['GET /api/stations', 'GET /api/stations/:code'],
      trains: [
        'GET /api/trains/search?from=MUM&to=SBR&date=YYYY-MM-DD&passengers=1',
        'GET /api/trains/:scheduleId',
        'GET /api/trains/:scheduleId/seats?date=YYYY-MM-DD',
      ],
      bookings: [
        'POST /api/bookings/lock-seats',
        'POST /api/bookings',
        'GET /api/bookings',
        'GET /api/bookings/:id',
        'POST /api/bookings/:id/arrive-station',
        'POST /api/bookings/:id/board',
        'POST /api/bookings/:id/cancel',
        'POST /api/bookings/:id/assistance',
      ],
      tickets: ['GET /api/tickets/booking/:bookingId', 'POST /api/tickets/validate'],
      notifications: [
        'GET /api/notifications',
        'PATCH /api/notifications/:id/read',
        'POST /api/notifications/read-all',
      ],
      simulator: [
        'GET /api/simulator/status/:scheduleId',
        'POST /api/simulator/:scheduleId/start',
        'POST /api/simulator/:scheduleId/pause',
        'POST /api/simulator/:scheduleId/reset',
        'POST /api/simulator/:scheduleId/speed',
        'POST /api/simulator/:scheduleId/open-boarding',
        'POST /api/simulator/:scheduleId/delay',
        'POST /api/simulator/:scheduleId/platform-change',
        'POST /api/simulator/:scheduleId/advance',
      ],
      operations: [
        'GET /api/operations/overview',
        'GET /api/operations/trains',
        'GET /api/operations/trains/:scheduleId',
        'GET /api/operations/platforms?stationCode=MUM',
        'POST /api/operations/platforms/assign',
        'GET /api/operations/bookings',
        'GET /api/operations/bookings/:id',
        'POST /api/operations/gate/scan',
        'GET /api/operations/announcements',
        'POST /api/operations/announcements',
        'GET /api/operations/analytics',
        'GET /api/operations/events',
        'POST /api/operations/simulator/:scheduleId/start',
        'POST /api/operations/simulator/:scheduleId/pause',
        'POST /api/operations/simulator/:scheduleId/reset',
        'POST /api/operations/simulator/:scheduleId/speed',
        'POST /api/operations/simulator/:scheduleId/open-boarding',
        'POST /api/operations/simulator/:scheduleId/delay',
        'POST /api/operations/simulator/:scheduleId/advance',
        'POST /api/operations/simulator/:scheduleId/trigger-approach',
      ],
    },
  });
});

export default router;
