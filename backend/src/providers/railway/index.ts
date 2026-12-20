export {
  type IRailwayDataProvider,
  type PlatformOverrideCommand,
} from './railwayDataProvider';
export { VirtualRailwayProvider, virtualRailwayProvider } from './virtualRailwayProvider';
export { LiveFeedProviderStub, liveFeedProviderStub } from './liveFeedProvider.stub';

import { IRailwayDataProvider } from './railwayDataProvider';
import { liveFeedProviderStub } from './liveFeedProvider.stub';
import { virtualRailwayProvider } from './virtualRailwayProvider';

/**
 * Resolves the configured `IRailwayDataProvider` implementation.
 * Defaults to `VIRTUAL_ENGINE` (Virtual Railway Engine v2).
 */
export function getRailwayDataProvider(
  source: 'VIRTUAL_ENGINE' | 'EXTERNAL_FEED' = process.env.RAILWAY_DATA_PROVIDER === 'EXTERNAL_FEED'
    ? 'EXTERNAL_FEED'
    : 'VIRTUAL_ENGINE'
): IRailwayDataProvider {
  return source === 'EXTERNAL_FEED' ? liveFeedProviderStub : virtualRailwayProvider;
}
