import { stationEdgeUpdateSchema, stationNavigationQuerySchema } from '@pravaha/contracts/schemas';
import { Router } from 'express';
import { optionalAuth, requireAuth, requireOperations } from '../../middleware/auth';
import { requireIntParam } from '../../middleware/validateParams';
import { stationNavigationService } from './stationNavigation.service';

export const stationNavigationPublicRouter = Router();

stationNavigationPublicRouter.get('/:code/navigation', optionalAuth, async (req, res, next) => {
  try {
    const parsed = stationNavigationQuerySchema.parse(req.query);
    if (parsed.bookingId && !req.user) {
      res.status(401).json({ error: 'Authentication required when resolving booking navigation', code: 'UNAUTHORIZED' });
      return;
    }

    const result = await stationNavigationService.calculateNavigationRoute({
      stationCode: String(req.params.code),
      fromNode: parsed.fromNode,
      checkpoint: parsed.checkpoint,
      toPlatform: parsed.toPlatform,
      toNode: parsed.toNode,
      coachCode: parsed.coachCode,
      stepFree: parsed.stepFree,
      wheelchair: parsed.wheelchair,
      bookingId: parsed.bookingId,
      trainRunId: parsed.trainRunId,
      requesterUserId: req.user?.userId,
      requesterRole: req.user?.role,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

stationNavigationPublicRouter.get('/:code/navigation/graph', async (req, res, next) => {
  try {
    const graph = await stationNavigationService.getStationGraph(String(req.params.code));
    res.json({
      isIllustrativeLayout: true,
      ...graph,
    });
  } catch (err) {
    next(err);
  }
});

export const stationNavigationOpsRouter = Router();
stationNavigationOpsRouter.use(requireAuth, requireOperations);

stationNavigationOpsRouter.get('/stations/:code/navigation-edges', async (req, res, next) => {
  try {
    const graph = await stationNavigationService.getStationGraph(String(req.params.code));
    res.json({
      stationCode: graph.stationCode,
      stationName: graph.stationName,
      isIllustrativeLayout: true,
      edges: graph.edges,
      nodes: graph.nodes,
    });
  } catch (err) {
    next(err);
  }
});

stationNavigationOpsRouter.patch(
  '/navigation/edges/:edgeId',
  requireIntParam('edgeId'),
  async (req, res, next) => {
    try {
      const payload = stationEdgeUpdateSchema.parse(req.body);
      const updated = await stationNavigationService.updateEdgeStatus(
        Number(req.params.edgeId),
        payload,
        req.user!.userId
      );
      res.json({ edge: updated });
    } catch (err) {
      next(err);
    }
  }
);
