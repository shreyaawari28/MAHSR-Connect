import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { requireUuidParam } from '../../middleware/validateParams';
import { journeyRecoveryService } from './recovery.service';

export const journeyRecoveryRouter = Router();

journeyRecoveryRouter.get(
  '/bookings/:bookingId/recovery',
  requireAuth,
  requireUuidParam('bookingId'),
  async (req, res, next) => {
    try {
      const result = await journeyRecoveryService.evaluateDisruptionsForBooking(
        String(req.params.bookingId),
        {
          requesterUserId: req.user!.userId,
          requesterRole: req.user!.role,
          emitOutbox: false,
        }
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

journeyRecoveryRouter.post(
  '/recovery/offers/:offerId/accept',
  requireAuth,
  requireUuidParam('offerId'),
  async (req, res, next) => {
    try {
      const outcome = await journeyRecoveryService.acceptRecoveryOffer(
        String(req.params.offerId),
        req.user!.userId
      );
      res.json(outcome);
    } catch (err) {
      next(err);
    }
  }
);

journeyRecoveryRouter.post(
  '/recovery/offers/:offerId/request-assistance',
  requireAuth,
  requireUuidParam('offerId'),
  async (req, res, next) => {
    try {
      const note = typeof req.body?.note === 'string' ? req.body.note : undefined;
      const offer = await journeyRecoveryService.requestAssistanceForOffer(
        String(req.params.offerId),
        req.user!.userId,
        note
      );
      res.json({ offer });
    } catch (err) {
      next(err);
    }
  }
);

journeyRecoveryRouter.post(
  '/recovery/offers/:offerId/dismiss',
  requireAuth,
  requireUuidParam('offerId'),
  async (req, res, next) => {
    try {
      const offer = await journeyRecoveryService.dismissOffer(
        String(req.params.offerId),
        req.user!.userId
      );
      res.json({ offer });
    } catch (err) {
      next(err);
    }
  }
);
