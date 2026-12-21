import crypto from 'node:crypto';
import {
  IUser,
  normalizeEmailIdentifier,
  normalizePhoneIdentifier,
  OtpChallengeModel,
  UserModel,
} from '../../db/models';
import type { OtpChallengeRecord, UserPrefsRecord } from './auth.repository';

function mapUserToPublicRow(doc: IUser): Record<string, unknown> {
  return {
    id: doc._id,
    email: doc.email ?? null,
    email_verified: Boolean(doc.emailVerified),
    phone: doc.phone ?? null,
    phone_verified: Boolean(doc.phoneVerified),
    full_name: doc.fullName,
    is_guest: Boolean(doc.isGuest),
    auth_provider: doc.authProvider ?? (doc.isGuest ? 'guest' : 'email'),
    role: doc.role,
    preferred_language: doc.preferredLanguage,
    notification_prefs: doc.notificationPrefs,
    accessibility_prefs: doc.accessibilityPrefs,
    created_at: doc.createdAt ?? new Date(),
  };
}

function mapUserToWithPasswordRow(doc: IUser): Record<string, unknown> {
  return {
    ...mapUserToPublicRow(doc),
    password_hash: doc.passwordHash ?? null,
  };
}

/**
 * MongoDB persistence adapter for user accounts and SMS/Email OTP challenges.
 * Preserves the exact return shapes and semantics of PostgreSQL `AuthRepository`
 * without exposing Mongoose internal metadata (`_id`, `__v`).
 */
export class MongoAuthRepository {
  async findNonGuestByPhone(phone: string) {
    const normalized = normalizePhoneIdentifier(phone);
    if (!normalized) return null;
    const doc = await UserModel.findOne({
      isGuest: false,
      phoneNormalized: normalized,
    }).lean<IUser>();
    return doc ? mapUserToPublicRow(doc) : null;
  }

  async markPhoneVerified(userId: string, phone: string) {
    const normalized = normalizePhoneIdentifier(phone);
    const doc = await UserModel.findByIdAndUpdate(
      userId,
      {
        $set: {
          phone,
          ...(normalized ? { phoneNormalized: normalized } : {}),
          phoneVerified: true,
        },
      },
      { returnDocument: 'after' }
    ).lean<IUser>();
    if (!doc) {
      throw new Error('User not found');
    }
    return mapUserToPublicRow(doc);
  }

  async createPhonePassenger(phone: string, fullName: string, preferredLanguage: string) {
    const normalized = normalizePhoneIdentifier(phone);
    const doc = await UserModel.create({
      _id: crypto.randomUUID(),
      phone,
      phoneNormalized: normalized,
      phoneVerified: true,
      fullName,
      isGuest: false,
      authProvider: 'phone',
      role: 'PASSENGER',
      preferredLanguage,
    });
    return mapUserToPublicRow(doc.toObject());
  }

  async findUserIdByEmail(email: string): Promise<string | null> {
    const normalized = normalizeEmailIdentifier(email);
    if (!normalized) return null;
    const doc = await UserModel.findOne({ emailNormalized: normalized })
      .select({ _id: 1 })
      .lean<{ _id: string }>();
    return doc?._id ?? null;
  }

  async createEmailPassenger(params: {
    email: string;
    phone: string | null;
    passwordHash: string;
    fullName: string;
    preferredLanguage: string;
  }) {
    const emailNormalized = normalizeEmailIdentifier(params.email);
    const phoneNormalized = normalizePhoneIdentifier(params.phone);
    const doc = await UserModel.create({
      _id: crypto.randomUUID(),
      email: params.email,
      emailNormalized,
      emailVerified: false,
      phone: params.phone ?? undefined,
      phoneNormalized,
      phoneVerified: false,
      passwordHash: params.passwordHash,
      fullName: params.fullName,
      isGuest: false,
      authProvider: 'email',
      role: 'PASSENGER',
      preferredLanguage: params.preferredLanguage,
    });
    return mapUserToPublicRow(doc.toObject());
  }

  async findUserWithPasswordByEmail(email: string) {
    const normalized = normalizeEmailIdentifier(email);
    if (!normalized) return null;
    const doc = await UserModel.findOne({ emailNormalized: normalized }).lean<IUser>();
    return doc ? mapUserToWithPasswordRow(doc) : null;
  }

  async createGuestPassenger(fullName: string, preferredLanguage: string) {
    const doc = await UserModel.create({
      _id: crypto.randomUUID(),
      fullName,
      isGuest: true,
      authProvider: 'guest',
      role: 'PASSENGER',
      preferredLanguage,
    });
    return mapUserToPublicRow(doc.toObject());
  }

  async findNonGuestByEmail(email: string) {
    const normalized = normalizeEmailIdentifier(email);
    if (!normalized) return null;
    const doc = await UserModel.findOne({
      isGuest: false,
      emailNormalized: normalized,
    }).lean<IUser>();
    return doc ? mapUserToPublicRow(doc) : null;
  }

  async markEmailVerified(userId: string, email: string) {
    const normalized = normalizeEmailIdentifier(email);
    const doc = await UserModel.findByIdAndUpdate(
      userId,
      {
        $set: {
          emailVerified: true,
          ...(normalized ? { emailNormalized: normalized } : {}),
        },
      },
      { returnDocument: 'after' }
    ).lean<IUser>();
    if (!doc) {
      throw new Error('User not found');
    }
    return mapUserToPublicRow(doc);
  }

  async createEmailOtpPassenger(email: string, fullName: string, preferredLanguage: string) {
    const normalized = normalizeEmailIdentifier(email);
    const doc = await UserModel.create({
      _id: crypto.randomUUID(),
      email,
      emailNormalized: normalized,
      emailVerified: true,
      fullName,
      isGuest: false,
      authProvider: 'email',
      role: 'PASSENGER',
      preferredLanguage,
    });
    return mapUserToPublicRow(doc.toObject());
  }

  async findByGoogleSub(googleSub: string) {
    const doc = await UserModel.findOne({ googleSub }).lean<IUser>();
    return doc ? mapUserToPublicRow(doc) : null;
  }

  async linkGoogleSub(userId: string, googleSub: string) {
    const doc = await UserModel.findByIdAndUpdate(
      userId,
      {
        $set: {
          googleSub,
          emailVerified: true,
        },
      },
      { returnDocument: 'after' }
    ).lean<IUser>();
    if (!doc) {
      throw new Error('User not found');
    }
    return mapUserToPublicRow(doc);
  }

  async createGooglePassenger(params: {
    email: string;
    fullName: string;
    googleSub: string;
    preferredLanguage: string;
  }) {
    const normalized = normalizeEmailIdentifier(params.email);
    const doc = await UserModel.create({
      _id: crypto.randomUUID(),
      email: params.email,
      emailNormalized: normalized,
      emailVerified: true,
      fullName: params.fullName,
      googleSub: params.googleSub,
      isGuest: false,
      authProvider: 'google',
      role: 'PASSENGER',
      preferredLanguage: params.preferredLanguage,
    });
    return mapUserToPublicRow(doc.toObject());
  }

  async findUserById(userId: string) {
    const doc = await UserModel.findById(userId).lean<IUser>();
    return doc ? mapUserToPublicRow(doc) : null;
  }

  async findUserPreferences(userId: string): Promise<UserPrefsRecord | null> {
    const doc = await UserModel.findById(userId)
      .select({
        fullName: 1,
        phone: 1,
        phoneVerified: 1,
        preferredLanguage: 1,
        notificationPrefs: 1,
        accessibilityPrefs: 1,
        updatedAt: 1,
      })
      .lean<IUser>();
    if (!doc) return null;
    return {
      full_name: doc.fullName,
      phone: doc.phone ?? null,
      phone_verified: Boolean(doc.phoneVerified),
      preferred_language: doc.preferredLanguage,
      notification_prefs: doc.notificationPrefs as unknown as Record<string, unknown>,
      accessibility_prefs: doc.accessibilityPrefs as unknown as Record<string, unknown>,
      updated_at: doc.updatedAt ?? new Date(),
    };
  }

  async updateUserPreferences(params: {
    userId: string;
    fullName?: string;
    phone?: string;
    preferredLanguage?: string;
    notificationPrefs: Record<string, unknown>;
    accessibilityPrefs: Record<string, unknown>;
  }) {
    const setFields: Record<string, unknown> = {
      notificationPrefs: params.notificationPrefs,
      accessibilityPrefs: params.accessibilityPrefs,
    };
    if (params.fullName !== undefined) {
      setFields.fullName = params.fullName;
    }
    if (params.phone !== undefined) {
      setFields.phone = params.phone;
      setFields.phoneNormalized = normalizePhoneIdentifier(params.phone);
    }
    if (params.preferredLanguage !== undefined) {
      setFields.preferredLanguage = params.preferredLanguage;
    }

    const doc = await UserModel.findByIdAndUpdate(
      params.userId,
      { $set: setFields },
      { returnDocument: 'after' }
    ).lean<IUser>();
    if (!doc) {
      throw new Error('User not found');
    }
    return mapUserToPublicRow(doc);
  }

  async countRecentOtpRequests(phone: string, windowMinutes: number): Promise<number> {
    const normalized = normalizePhoneIdentifier(phone) ?? phone;
    const cutoff = new Date(Date.now() - windowMinutes * 60_000);
    return OtpChallengeModel.countDocuments({
      channel: 'phone',
      identifier: normalized,
      createdAt: { $gt: cutoff },
    });
  }

  async findLatestOtpCreatedAt(phone: string): Promise<Date | null> {
    const normalized = normalizePhoneIdentifier(phone) ?? phone;
    const doc = await OtpChallengeModel.findOne({
      channel: 'phone',
      identifier: normalized,
    })
      .sort({ createdAt: -1 })
      .select({ createdAt: 1 })
      .lean<{ createdAt: Date }>();
    return doc?.createdAt ?? null;
  }

  async createOtpChallenge(phone: string, otpHash: string, expirySeconds: number) {
    const normalized = normalizePhoneIdentifier(phone) ?? phone;
    await OtpChallengeModel.create({
      _id: crypto.randomUUID(),
      channel: 'phone',
      identifier: normalized,
      otpHash,
      expiresAt: new Date(Date.now() + expirySeconds * 1000),
    });
  }

  async findLatestActiveOtpChallenge(phone: string): Promise<OtpChallengeRecord | null> {
    const normalized = normalizePhoneIdentifier(phone) ?? phone;
    const doc = await OtpChallengeModel.findOne({
      channel: 'phone',
      identifier: normalized,
      consumedAt: null,
    })
      .sort({ createdAt: -1 })
      .lean<{
        _id: string;
        otpHash: string;
        expiresAt: Date;
        attempts: number;
        maxAttempts: number;
      }>();
    if (!doc) return null;
    return {
      id: doc._id,
      otp_hash: doc.otpHash,
      expires_at: doc.expiresAt,
      attempts: doc.attempts,
      max_attempts: doc.maxAttempts,
    };
  }

  async incrementOtpAttempts(challengeId: string) {
    await OtpChallengeModel.updateOne({ _id: challengeId }, { $inc: { attempts: 1 } });
  }

  async consumeOtpChallenge(challengeId: string): Promise<boolean> {
    const res = await OtpChallengeModel.updateOne(
      { _id: challengeId, consumedAt: null },
      { $set: { consumedAt: new Date() } }
    );
    return res.modifiedCount > 0;
  }

  async countRecentEmailOtpRequests(email: string, windowMinutes: number): Promise<number> {
    const normalized = normalizeEmailIdentifier(email) ?? email.toLowerCase();
    const cutoff = new Date(Date.now() - windowMinutes * 60_000);
    return OtpChallengeModel.countDocuments({
      channel: 'email',
      identifier: normalized,
      createdAt: { $gt: cutoff },
    });
  }

  async findLatestEmailOtpCreatedAt(email: string): Promise<Date | null> {
    const normalized = normalizeEmailIdentifier(email) ?? email.toLowerCase();
    const doc = await OtpChallengeModel.findOne({
      channel: 'email',
      identifier: normalized,
    })
      .sort({ createdAt: -1 })
      .select({ createdAt: 1 })
      .lean<{ createdAt: Date }>();
    return doc?.createdAt ?? null;
  }

  async createEmailOtpChallenge(email: string, otpHash: string, expirySeconds: number) {
    const normalized = normalizeEmailIdentifier(email) ?? email.toLowerCase();
    await OtpChallengeModel.create({
      _id: crypto.randomUUID(),
      channel: 'email',
      identifier: normalized,
      otpHash,
      expiresAt: new Date(Date.now() + expirySeconds * 1000),
    });
  }

  async findLatestActiveEmailOtpChallenge(email: string): Promise<OtpChallengeRecord | null> {
    const normalized = normalizeEmailIdentifier(email) ?? email.toLowerCase();
    const doc = await OtpChallengeModel.findOne({
      channel: 'email',
      identifier: normalized,
      consumedAt: null,
    })
      .sort({ createdAt: -1 })
      .lean<{
        _id: string;
        otpHash: string;
        expiresAt: Date;
        attempts: number;
        maxAttempts: number;
      }>();
    if (!doc) return null;
    return {
      id: doc._id,
      otp_hash: doc.otpHash,
      expires_at: doc.expiresAt,
      attempts: doc.attempts,
      max_attempts: doc.maxAttempts,
    };
  }

  async incrementEmailOtpAttempts(challengeId: string) {
    await OtpChallengeModel.updateOne({ _id: challengeId }, { $inc: { attempts: 1 } });
  }

  async consumeEmailOtpChallenge(challengeId: string): Promise<boolean> {
    const res = await OtpChallengeModel.updateOne(
      { _id: challengeId, consumedAt: null },
      { $set: { consumedAt: new Date() } }
    );
    return res.modifiedCount > 0;
  }

  // Compatibility aliases matching AuthRepository
  findPublicUserById(userId: string) {
    return this.findUserById(userId);
  }
  findUserPrefsById(userId: string) {
    return this.findUserPreferences(userId);
  }
  updatePreferences(params: {
    userId: string;
    fullName?: string;
    phone?: string | null;
    phoneVerified?: boolean;
    preferredLanguage?: string;
    notificationPrefs: Record<string, unknown>;
    accessibilityPrefs: Record<string, unknown>;
  }) {
    return this.updateUserPreferences({
      ...params,
      phone: params.phone ?? undefined,
    });
  }
  findLatestActiveOtpCreatedAt(phone: string) {
    return this.findLatestOtpCreatedAt(phone);
  }
  async consumePendingOtpsAndInsert(phone: string, otpHash: string, expirySeconds: number, _maxAttempts?: number) {
    const normalized = normalizePhoneIdentifier(phone) ?? phone;
    await OtpChallengeModel.updateMany(
      { channel: 'phone', identifier: normalized, consumedAt: null },
      { $set: { consumedAt: new Date() } }
    );
    const id = crypto.randomUUID();
    await OtpChallengeModel.create({
      _id: id,
      channel: 'phone',
      identifier: normalized,
      otpHash,
      expiresAt: new Date(Date.now() + expirySeconds * 1000),
    });
    return id;
  }
  async deleteOtpChallenge(challengeId: string) {
    await OtpChallengeModel.deleteOne({ _id: challengeId });
  }
  updateOtpAttempts(challengeId: string, attempts: number) {
    return OtpChallengeModel.updateOne({ _id: challengeId }, { $set: { attempts } });
  }
  findNonGuestByGoogleSub(googleSub: string) {
    return this.findByGoogleSub(googleSub);
  }
  linkGoogleSubAndVerifyEmail(userId: string, googleSub: string, _email?: string) {
    return this.linkGoogleSub(userId, googleSub);
  }
  findLatestActiveEmailOtpCreatedAt(email: string) {
    return this.findLatestEmailOtpCreatedAt(email);
  }
  async consumePendingEmailOtpsAndInsert(email: string, otpHash: string, expirySeconds: number, _maxAttempts?: number) {
    const normalized = normalizeEmailIdentifier(email) ?? email.toLowerCase();
    await OtpChallengeModel.updateMany(
      { channel: 'email', identifier: normalized, consumedAt: null },
      { $set: { consumedAt: new Date() } }
    );
    const id = crypto.randomUUID();
    await OtpChallengeModel.create({
      _id: id,
      channel: 'email',
      identifier: normalized,
      otpHash,
      expiresAt: new Date(Date.now() + expirySeconds * 1000),
    });
    return id;
  }
  async deleteEmailOtpChallenge(challengeId: string) {
    await OtpChallengeModel.deleteOne({ _id: challengeId });
  }
  updateEmailOtpAttempts(challengeId: string, attempts: number) {
    return OtpChallengeModel.updateOne({ _id: challengeId }, { $set: { attempts } });
  }
}

export const mongoAuthRepository = new MongoAuthRepository();
