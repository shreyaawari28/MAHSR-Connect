import crypto from 'node:crypto';
import {
  AccessibilityPrefs,
  LanguageCode,
  NotificationPrefs,
  UserRole,
} from '@pravaha/contracts';
import { Schema, model, models } from 'mongoose';

export type AuthProvider = 'email' | 'phone' | 'google' | 'clerk' | 'guest';

export interface IUser {
  _id: string;
  email?: string;
  emailNormalized?: string;
  emailVerified: boolean;
  phone?: string;
  phoneNormalized?: string;
  phoneVerified: boolean;
  passwordHash?: string;
  fullName: string;
  isGuest: boolean;
  authProvider: AuthProvider;
  googleSub?: string;
  clerkUserId?: string;
  role: UserRole;
  preferredLanguage: LanguageCode;
  notificationPrefs: NotificationPrefs;
  accessibilityPrefs: AccessibilityPrefs;
  createdAt?: Date;
  updatedAt?: Date;
}

export function normalizeEmailIdentifier(email?: string | null): string | undefined {
  const trimmed = (email || '').trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function normalizePhoneIdentifier(phone?: string | null): string | undefined {
  const compacted = (phone || '').replace(/[\s\-()]/g, '').trim();
  return compacted.length > 0 ? compacted : undefined;
}

const notificationPrefsSchema = new Schema<NotificationPrefs>(
  {
    departureReminder: { type: Boolean, required: true, default: true },
    boardingAlerts: { type: Boolean, required: true, default: true },
    platformChanges: { type: Boolean, required: true, default: true },
    delayAlerts: { type: Boolean, required: true, default: true },
    arrivalAlerts: { type: Boolean, required: true, default: true },
  },
  { _id: false }
);

const accessibilityPrefsSchema = new Schema<AccessibilityPrefs>(
  {
    wheelchairAssistance: { type: Boolean, required: true, default: false },
    stepFreeRouteOnly: { type: Boolean, required: true, default: false },
    visualHighContrast: { type: Boolean, required: true, default: false },
    audioGuidance: { type: Boolean, required: true, default: false },
  },
  { _id: false }
);

const userSchema = new Schema<IUser>(
  {
    _id: { type: String, default: () => crypto.randomUUID() },
    email: { type: String, trim: true, maxlength: 255 },
    emailNormalized: { type: String, trim: true, lowercase: true, maxlength: 255 },
    emailVerified: { type: Boolean, required: true, default: false },
    phone: { type: String, trim: true, maxlength: 30 },
    phoneNormalized: { type: String, trim: true, maxlength: 30 },
    phoneVerified: { type: Boolean, required: true, default: false },
    passwordHash: { type: String },
    fullName: { type: String, required: true, trim: true, minlength: 1, maxlength: 120 },
    isGuest: { type: Boolean, required: true, default: false },
    authProvider: {
      type: String,
      required: true,
      enum: ['email', 'phone', 'google', 'clerk', 'guest'],
      default: 'email',
    },
    googleSub: { type: String, trim: true, maxlength: 255 },
    clerkUserId: { type: String, trim: true, maxlength: 255 },
    role: {
      type: String,
      required: true,
      enum: ['PASSENGER', 'OPERATIONS_ADMIN'],
      default: 'PASSENGER',
    },
    preferredLanguage: {
      type: String,
      required: true,
      enum: ['en', 'hi', 'gu', 'mr'],
      default: 'en',
    },
    notificationPrefs: {
      type: notificationPrefsSchema,
      required: true,
      default: () => ({}),
    },
    accessibilityPrefs: {
      type: accessibilityPrefsSchema,
      required: true,
      default: () => ({}),
    },
  },
  {
    collection: 'users',
    timestamps: true,
    versionKey: false,
  }
);

userSchema.pre('validate', function normalizeIdentityFields() {
  if (this.email && !this.emailNormalized) {
    this.emailNormalized = normalizeEmailIdentifier(this.email);
  }
  if (this.emailNormalized) {
    this.emailNormalized = normalizeEmailIdentifier(this.emailNormalized);
  }
  if (this.phone && !this.phoneNormalized) {
    this.phoneNormalized = normalizePhoneIdentifier(this.phone);
  }
  if (this.phoneNormalized) {
    this.phoneNormalized = normalizePhoneIdentifier(this.phoneNormalized);
  }
});

// Partial unique indexes for optional authentication identifiers (never index null/undefined)
userSchema.index(
  { emailNormalized: 1 },
  { unique: true, partialFilterExpression: { emailNormalized: { $type: 'string' } } }
);
userSchema.index(
  { phoneNormalized: 1 },
  {
    unique: true,
    partialFilterExpression: { phoneNormalized: { $type: 'string' }, isGuest: false },
  }
);
userSchema.index(
  { googleSub: 1 },
  { unique: true, partialFilterExpression: { googleSub: { $type: 'string' } } }
);
userSchema.index(
  { clerkUserId: 1 },
  { unique: true, partialFilterExpression: { clerkUserId: { $type: 'string' } } }
);

export const UserModel = models.User || model<IUser>('User', userSchema, 'users');
