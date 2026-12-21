import {
  assistanceSchema,
  createBookingSchema,
  lockSeatsSchema,
} from '@pravaha/contracts/schemas';
import { Router } from 'express';
import { requireAuth, requireOperations } from '../../middleware/auth';
import { requireUuidParam } from '../../middleware/validateParams';
import { mongoReservationService as reservationService } from './reservation.mongo.service';

const router = Router();

router.post('/lock-seats', requireAuth, async (req, res, next) => {
  try {
    const body = lockSeatsSchema.parse(req.body);
    const result = await reservationService.lockSeats(req.user!.userId, body);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/', requireAuth, async (req, res, next) => {
  try {
    const body = createBookingSchema.parse(req.body);
    const headerKey =
      typeof req.headers['idempotency-key'] === 'string'
        ? req.headers['idempotency-key'].trim()
        : undefined;
    const detail = await reservationService.createBooking(req.user!.userId, {
      ...body,
      idempotencyKey: body.idempotencyKey || (headerKey && headerKey.length >= 4 ? headerKey : undefined),
    });
    res.status(201).json({ booking: detail });
  } catch (err) {
    next(err);
  }
});

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const bookings = await reservationService.listUserBookings(req.user!.userId);
    res.json({ bookings });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', requireAuth, requireUuidParam('id'), async (req, res, next) => {
  try {
    const detail = await reservationService.getBookingDetail(String(req.params.id), req.user!.userId);
    if (!detail) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }
    res.json({ booking: detail });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/arrive-station', requireAuth, requireUuidParam('id'), async (req, res, next) => {
  try {
    const detail = await reservationService.arriveAtStation(String(req.params.id), req.user!.userId);
    if (!detail) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }
    res.json({ booking: detail });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/:id/board',
  requireAuth,
  requireOperations,
  requireUuidParam('id'),
  async (req, res, next) => {
    try {
      const detail = await reservationService.boardBooking(String(req.params.id), req.user!.userId);
      res.json({ booking: detail });
    } catch (err) {
      next(err);
    }
  }
);

router.post('/:id/cancel', requireAuth, requireUuidParam('id'), async (req, res, next) => {
  try {
    const detail = await reservationService.cancelBooking(String(req.params.id), req.user!.userId);
    res.json({ booking: detail });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/assistance', requireAuth, requireUuidParam('id'), async (req, res, next) => {
  try {
    const body = assistanceSchema.parse(req.body ?? {});
    const detail = await reservationService.requestAssistance(
      String(req.params.id),
      req.user!.userId,
      body.note
    );
    if (!detail) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }
    res.json({ booking: detail });
  } catch (err) {
    next(err);
  }
});

export default router;
