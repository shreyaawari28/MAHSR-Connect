import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { queryAuthorizedReplayEvents } from './outbox';

const router = Router();

router.get('/events', requireAuth, async (req, res, next) => {
  try {
    const rawAfterSeq = req.query.afterSeq !== undefined ? String(req.query.afterSeq).trim() : '0';
    if (!/^\d+$/.test(rawAfterSeq)) {
      res.status(400).json({ error: 'Invalid afterSeq parameter', code: 'INVALID_PARAMETER' });
      return;
    }

    const rawScheduleId =
      req.query.scheduleId !== undefined ? String(req.query.scheduleId).trim() : '';
    if (rawScheduleId && !/^[1-9]\d*$/.test(rawScheduleId)) {
      res.status(400).json({ error: 'Invalid scheduleId parameter', code: 'INVALID_PARAMETER' });
      return;
    }

    const rawRunId =
      req.query.trainRunId !== undefined ? String(req.query.trainRunId).trim() : '';
    if (rawRunId && !/^[1-9]\d*$/.test(rawRunId)) {
      res.status(400).json({ error: 'Invalid trainRunId parameter', code: 'INVALID_PARAMETER' });
      return;
    }

    const afterSeq = parseInt(rawAfterSeq, 10);
    const scheduleId = rawScheduleId ? parseInt(rawScheduleId, 10) : undefined;
    const trainRunId = rawRunId ? parseInt(rawRunId, 10) : undefined;
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit || '50'), 10) || 50));

    const result = await queryAuthorizedReplayEvents({
      userId: req.user!.userId,
      role: req.user!.role,
      afterSeq,
      scheduleId,
      trainRunId,
      limit,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
