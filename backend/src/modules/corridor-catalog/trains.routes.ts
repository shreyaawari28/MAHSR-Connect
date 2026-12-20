import { searchQuerySchema } from '@pravaha/contracts/schemas';
import { Router } from 'express';
import { optionalAuth } from '../../middleware/auth';
import { requireIntParam } from '../../middleware/validateParams';
import { catalogService } from './catalog.service';

const router = Router();

router.get('/search', async (req, res, next) => {
  try {
    const parsed = searchQuerySchema.parse(req.query);
    const data = await catalogService.searchTrains(parsed);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.get('/:scheduleId', requireIntParam('scheduleId'), async (req, res, next) => {
  try {
    const scheduleId = parseInt(String(req.params.scheduleId), 10);
    const schedule = await catalogService.getScheduleDetail(scheduleId);
    res.json({ schedule });
  } catch (err) {
    next(err);
  }
});

router.get('/:scheduleId/seats', optionalAuth, requireIntParam('scheduleId'), async (req, res, next) => {
  try {
    const scheduleId = parseInt(String(req.params.scheduleId), 10);
    const result = await catalogService.getSeats(
      scheduleId,
      req.query.date,
      req.user?.userId,
      req.query.from,
      req.query.to,
      req.query.runMode
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
