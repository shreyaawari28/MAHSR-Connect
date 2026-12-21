import crypto from 'node:crypto';
import { IUser, normalizeEmailIdentifier, normalizePhoneIdentifier, UserModel } from '../db/models';
import { ClerkAdapter, ResolvedAuthIdentity } from './clerkVerifier';

/**
 * MongoDB-backed Clerk JIT identity resolver.
 * Preserves the exact resolution order & conflict semantics of `resolveClerkIdentity`:
 * 1) Lookup by `clerkUserId`
 * 2) Link by verified email (if not already linked to another Clerk ID)
 * 3) Link by verified phone (if not already linked to another Clerk ID)
 * 4) Provision a new non-guest PASSENGER user
 */
export async function resolveClerkIdentityMongo(
  clerkUserId: string,
  adapter: ClerkAdapter
): Promise<ResolvedAuthIdentity> {
  const existingByClerk = await UserModel.findOne({ clerkUserId })
    .select({ _id: 1, role: 1, isGuest: 1 })
    .lean<IUser>();

  if (existingByClerk) {
    return {
      userId: existingByClerk._id,
      role: existingByClerk.role,
      isGuest: Boolean(existingByClerk.isGuest),
    };
  }

  const profile = await adapter.fetchUserProfile(clerkUserId);
  const emailNorm = normalizeEmailIdentifier(profile.verifiedEmail);
  const phoneNorm = normalizePhoneIdentifier(profile.verifiedPhone);

  if (emailNorm) {
    const byEmail = await UserModel.findOne({ emailNormalized: emailNorm, isGuest: false })
      .select({ _id: 1, role: 1, isGuest: 1, clerkUserId: 1 })
      .lean<IUser>();
    if (byEmail) {
      if (byEmail.clerkUserId && byEmail.clerkUserId !== clerkUserId) {
        throw new Error('Email is already linked to another Clerk account');
      }
      await UserModel.updateOne(
        { _id: byEmail._id },
        { $set: { clerkUserId, emailVerified: true } }
      );
      return {
        userId: byEmail._id,
        role: byEmail.role,
        isGuest: Boolean(byEmail.isGuest),
      };
    }
  }

  if (phoneNorm) {
    const byPhone = await UserModel.findOne({ phoneNormalized: phoneNorm, isGuest: false })
      .select({ _id: 1, role: 1, isGuest: 1, clerkUserId: 1 })
      .lean<IUser>();
    if (byPhone) {
      if (byPhone.clerkUserId && byPhone.clerkUserId !== clerkUserId) {
        throw new Error('Phone is already linked to another Clerk account');
      }
      await UserModel.updateOne(
        { _id: byPhone._id },
        { $set: { clerkUserId, phoneVerified: true } }
      );
      return {
        userId: byPhone._id,
        role: byPhone.role,
        isGuest: Boolean(byPhone.isGuest),
      };
    }
  }

  try {
    const created = await UserModel.create({
      _id: crypto.randomUUID(),
      clerkUserId,
      email: profile.verifiedEmail ?? undefined,
      emailNormalized: emailNorm,
      emailVerified: Boolean(emailNorm),
      phone: profile.verifiedPhone ?? undefined,
      phoneNormalized: phoneNorm,
      phoneVerified: Boolean(phoneNorm),
      fullName: profile.fullName || 'PRAVAHA Passenger',
      isGuest: false,
      authProvider: profile.authProvider,
      role: 'PASSENGER',
      preferredLanguage: 'en',
    });
    return {
      userId: created._id,
      role: created.role,
      isGuest: false,
    };
  } catch (err: unknown) {
    if ((err as { code?: number })?.code === 11000) {
      const raced = await UserModel.findOne({ clerkUserId })
        .select({ _id: 1, role: 1, isGuest: 1 })
        .lean<IUser>();
      if (raced) {
        return {
          userId: raced._id,
          role: raced.role,
          isGuest: Boolean(raced.isGuest),
        };
      }
    }
    throw err;
  }
}
