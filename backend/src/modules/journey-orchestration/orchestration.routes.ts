import { acknowledgeRecommendationSchema, updateCheckpointSchema } from '@pravaha/contracts/schemas';
import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { requireUuidParam } from '../../middleware/validateParams';
import { journeyOrchestrationService } from './orchestration.service';

export const journeyOrchestrationRouter = Router();

journeyOrchestrationRouter.get(
  '/bookings/:bookingId/orchestration',
  requireAuth,
  requireUuidParam('bookingId'),
  async (req, res, next) => {
    try {
      const snapshot = await journeyOrchestrationService.evaluateBooking(
        String(req.params.bookingId),
        {
          requesterUserId: req.user!.userId,
          requesterRole: req.user!.role,
          emitOutboxOnChange: false,
        }
      );
      res.json({ orchestration: snapshot });
    } catch (err) {
      next(err);
    }
  }
);

journeyOrchestrationRouter.post(
  '/bookings/:bookingId/checkpoint',
  requireAuth,
  requireUuidParam('bookingId'),
  async (req, res, next) => {
    try {
      const payload = updateCheckpointSchema.parse(req.body);
      const snapshot = await journeyOrchestrationService.updatePassengerCheckpoint(
        String(req.params.bookingId),
        req.user!.userId,
        payload.checkpoint,
        payload.clientUpdatedAt
      );
      res.json({ orchestration: snapshot });
    } catch (err) {
      next(err);
    }
  }
);

journeyOrchestrationRouter.post(
  '/orchestration/recommendations/:recommendationId/acknowledge',
  requireAuth,
  requireUuidParam('recommendationId'),
  async (req, res, next) => {
    try {
      acknowledgeRecommendationSchema.parse(req.body ?? {});
      const recommendation = await journeyOrchestrationService.acknowledgeRecommendation(
        String(req.params.recommendationId),
        req.user!.userId
      );
      res.json({ recommendation });
    } catch (err) {
      next(err);
    }
  }
);
