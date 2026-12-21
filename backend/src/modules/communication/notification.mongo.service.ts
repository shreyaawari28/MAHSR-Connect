import { NotificationModel, INotification } from '../../db/models';

export class MongoNotificationService {
  async listUserNotifications(userId: string) {
    const docs = await NotificationModel.find({ userId })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean<INotification[]>();
    const unreadCount = docs.filter((n) => !n.isRead && !n.isStale).length;
    return {
      unreadCount,
      notifications: docs.map((n) => ({
        id: n._id,
        bookingId: n.bookingId ?? null,
        trainId: n.trainId ?? null,
        trainRunId: n.trainRunId ?? null,
        eventType: n.eventType,
        priority: n.priority,
        title: n.title,
        body: n.body,
        metadata: n.metadata ?? {},
        actionType: n.actionType ?? null,
        actionLabelKey: n.actionLabelKey ?? null,
        actionParams: n.actionParams ?? null,
        isRead: n.isRead,
        isStale: n.isStale,
        createdAt: n.createdAt,
      })),
    };
  }

  async markRead(notificationId: string, userId: string): Promise<boolean> {
    const res = await NotificationModel.updateOne(
      { _id: notificationId, userId },
      { $set: { isRead: true } }
    );
    return res.matchedCount > 0;
  }

  async markAllRead(userId: string): Promise<number> {
    const res = await NotificationModel.updateMany(
      { userId, isRead: false },
      { $set: { isRead: true } }
    );
    return res.modifiedCount;
  }
}

export const mongoNotificationService = new MongoNotificationService();
