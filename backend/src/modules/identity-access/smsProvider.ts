import { env } from '../../config/env';

export type SmsProviderName = 'twilio' | 'msg91' | 'none';

/** Returns the active SMS OTP provider configured via environment variables. */
export function getConfiguredSmsProvider(): SmsProviderName {
  if (env.twilioAccountSid && env.twilioAuthToken && env.twilioFromNumber) {
    return 'twilio';
  }
  if (env.msg91AuthKey && env.msg91TemplateId) {
    return 'msg91';
  }
  return 'none';
}

export function isSmsProviderConfigured(): boolean {
  return getConfiguredSmsProvider() !== 'none';
}

export class SmsNotConfiguredError extends Error {
  public readonly code = 'SMS_PROVIDER_NOT_CONFIGURED';
  constructor() {
    super(
      'SMS delivery is not configured on the backend. Configure TWILIO_ACCOUNT_SID/TWILIO_AUTH_TOKEN/TWILIO_FROM_NUMBER or MSG91_AUTH_KEY/MSG91_TEMPLATE_ID.'
    );
  }
}

/** Sends a 6-digit OTP verification message using Twilio or MSG91. */
export async function sendOtpSms(phoneE164: string, otpCode: string): Promise<void> {
  const provider = getConfiguredSmsProvider();

  if (provider === 'twilio') {
    const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(
      env.twilioAccountSid
    )}/Messages.json`;
    const auth = Buffer.from(`${env.twilioAccountSid}:${env.twilioAuthToken}`).toString('base64');
    const body = new URLSearchParams({
      To: phoneE164,
      From: env.twilioFromNumber,
      Body: `Your PRAVAHA verification code is ${otpCode}. Valid for 5 minutes. Do not share this code.`,
    });

    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });

    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`SMS delivery failed (${resp.status}): ${errText.slice(0, 160)}`);
    }
    return;
  }

  if (provider === 'msg91') {
    const mobileDigits = phoneE164.replace(/^\+/, '');
    const resp = await fetch('https://control.msg91.com/api/v5/otp', {
      method: 'POST',
      headers: {
        authkey: env.msg91AuthKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        template_id: env.msg91TemplateId,
        mobile: mobileDigits,
        otp: otpCode,
      }),
    });

    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`MSG91 SMS delivery failed (${resp.status}): ${errText.slice(0, 160)}`);
    }
    return;
  }

  throw new SmsNotConfiguredError();
}
