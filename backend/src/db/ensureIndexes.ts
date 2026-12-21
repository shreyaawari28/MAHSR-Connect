import { Model } from 'mongoose';
import { connectMongoDB, disconnectMongoDB } from './connection';
import {
  BoardingRecordModel,
  BookingModel,
  CounterModel,
  DevicePushTokenModel,
  DomainOutboxEventModel,
  JourneyRecommendationModel,
  JourneyRecoveryOfferModel,
  JourneyShareLinkModel,
  JourneyStateHistoryModel,
  NotificationModel,
  OperationalAnnouncementModel,
  OtpChallengeModel,
  ProcessedDomainEventModel,
  PushDeliveryLogModel,
  ScheduleModel,
  ScheduledNotificationModel,
  SeatAllocationModel,
  SimulationClockModel,
  SimulationEventModel,
  StationModel,
  StationNavigationGraphModel,
  TrainModel,
  TrainRunModel,
  UserModel,
} from './models';

export const MONGO_MODELS: Array<Model<any>> = [
  CounterModel,
  UserModel,
  StationModel,
  TrainModel,
  ScheduleModel,
  TrainRunModel,
  BookingModel,
  SeatAllocationModel,
  SimulationClockModel,
  BoardingRecordModel,
  JourneyStateHistoryModel,
  DomainOutboxEventModel,
  ProcessedDomainEventModel,
  NotificationModel,
  DevicePushTokenModel,
  ScheduledNotificationModel,
  PushDeliveryLogModel,
  OperationalAnnouncementModel,
  SimulationEventModel,
  StationNavigationGraphModel,
  JourneyRecommendationModel,
  JourneyRecoveryOfferModel,
  JourneyShareLinkModel,
  OtpChallengeModel,
];

/**
 * Explicitly creates missing indexes for every PRAVAHA Mongoose model without
 * automatically dropping existing indexes (safe replacement for destructive syncIndexes()).
 */
export async function ensureMongoIndexes(): Promise<{
  modelsProcessed: string[];
}> {
  const modelsProcessed: string[] = [];
  for (const m of MONGO_MODELS) {
    await m.createIndexes();
    modelsProcessed.push(m.modelName);
  }
  return { modelsProcessed };
}

if (require.main === module) {
  connectMongoDB()
    .then(async () => {
      const result = await ensureMongoIndexes();
      console.log(
        `[MongoDB Indexes] Ensured indexes across ${result.modelsProcessed.length} models: ${result.modelsProcessed.join(', ')}`
      );
    })
    .then(async () => {
      await disconnectMongoDB();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('[MongoDB Indexes] Failed:', err);
      await disconnectMongoDB().catch(() => undefined);
      process.exit(1);
    });
}
