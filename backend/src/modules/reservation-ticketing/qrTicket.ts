import crypto from 'crypto';
import { env } from '../../config/env';

export interface SignedQrData {
  v: number;
  ticketCode: string;
  bookingRef: string;
  trainNumber: string;
  originCode: string;
  destinationCode: string;
  travelDate: string;
  seats: string[];
  issuedAt: string;
}

export function computeQrSignature(payloadString: string): string {
  return crypto
    .createHmac('sha256', env.qrSigningSecret)
    .update(payloadString)
    .digest('hex');
}

export function createSignedQrTicket(data: SignedQrData): {
  qrPayload: string;
  qrSignature: string;
} {
  const encodedData = Buffer.from(JSON.stringify(data), 'utf-8').toString('base64url');
  const signature = computeQrSignature(encodedData);
  const qrPayload = `MAHSR1.${encodedData}.${signature}`;
  return { qrPayload, qrSignature: signature };
}

export function verifySignedQrTicket(qrPayload: string): {
  valid: boolean;
  data?: SignedQrData;
  signature?: string;
  tampered?: boolean;
  reason?: string;
} {
  if (!qrPayload || typeof qrPayload !== 'string') {
    return { valid: false, tampered: false, reason: 'Empty QR payload' };
  }

  const trimmed = qrPayload.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts[0] !== 'MAHSR1') {
    return {
      valid: false,
      tampered: trimmed.startsWith('MAHSR1'),
      reason: trimmed.startsWith('MAHSR1')
        ? 'Tampered or malformed MAHSR QR structure'
        : 'Unrecognized MAHSR QR format',
    };
  }

  const [, encodedData, providedSig] = parts;
  const expectedSig = computeQrSignature(encodedData);

  const providedBuf = Buffer.from(providedSig, 'utf-8');
  const expectedBuf = Buffer.from(expectedSig, 'utf-8');
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return {
      valid: false,
      tampered: true,
      reason: 'Tampered QR ticket: cryptographic signature check failed',
    };
  }

  try {
    const decoded = JSON.parse(
      Buffer.from(encodedData, 'base64url').toString('utf-8')
    ) as SignedQrData;
    if (!decoded.ticketCode || !decoded.bookingRef) {
      return { valid: false, tampered: true, reason: 'Incomplete or tampered ticket claims' };
    }
    return { valid: true, data: decoded, signature: providedSig };
  } catch {
    return { valid: false, tampered: true, reason: 'Corrupted QR payload encoding' };
  }
}
