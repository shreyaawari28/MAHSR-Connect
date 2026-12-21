import { validateTicketSchema } from '@pravaha/contracts/schemas';
import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { requireUuidParam } from '../../middleware/validateParams';
import { mongoReservationService as reservationService } from './reservation.mongo.service';

const router = Router();

router.get('/booking/:bookingId', requireAuth, requireUuidParam('bookingId'), async (req, res, next) => {
  try {
    const ticket = await reservationService.getTicketForBooking(
      String(req.params.bookingId),
      req.user!.userId
    );
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found' });
      return;
    }
    res.json({ ticket });
  } catch (err) {
    next(err);
  }
});

router.post('/validate', requireAuth, async (req, res, next) => {
  try {
    const body = validateTicketSchema.parse(req.body);
    const result = await reservationService.verifyTicketReadOnly(body.qrPayload, req.user!);
    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

export default router;
