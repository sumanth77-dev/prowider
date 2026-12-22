import crypto from 'crypto';

/**
 * Computes HMAC-SHA256 signature over `${timestamp}.${rawBody}` so both the exact
 * payload bytes and timestamp are authenticated together against replay tampering.
 */
export function computeWebhookSignature(
  rawBody: Buffer | string,
  timestamp: string,
  secret: string
): string {
  const bodyBuffer = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, 'utf8');
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(`${timestamp}.`, 'utf8');
  hmac.update(bodyBuffer);
  return hmac.digest('hex');
}

export function verifyWebhookSignature(params: {
  rawBody: Buffer;
  timestampHeader: string | undefined;
  signatureHeader: string | undefined;
  secret: string;
  toleranceSeconds: number;
  nowMs?: number;
}): { valid: boolean; reason?: string } {
  const { rawBody, timestampHeader, signatureHeader, secret, toleranceSeconds, nowMs } = params;

  if (!timestampHeader || !signatureHeader) {
    return { valid: false, reason: 'Missing webhook signature or timestamp header' };
  }

  const parsedTimestamp = Number(timestampHeader);
  if (!Number.isFinite(parsedTimestamp) || parsedTimestamp <= 0) {
    return { valid: false, reason: 'Invalid webhook timestamp header' };
  }

  const currentSeconds = Math.floor((nowMs ?? Date.now()) / 1000);
  if (Math.abs(currentSeconds - parsedTimestamp) > toleranceSeconds) {
    return { valid: false, reason: 'Webhook timestamp is outside the freshness window' };
  }

  const providedHex = signatureHeader.startsWith('sha256=')
    ? signatureHeader.slice(7).trim().toLowerCase()
    : signatureHeader.trim().toLowerCase();

  if (!/^[a-f0-9]{64}$/.test(providedHex)) {
    return { valid: false, reason: 'Malformed webhook signature format' };
  }

  const expectedHex = computeWebhookSignature(rawBody, timestampHeader, secret);
  const providedBuf = Buffer.from(providedHex, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');

  if (providedBuf.length !== expectedBuf.length) {
    return { valid: false, reason: 'Webhook signature mismatch' };
  }

  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return { valid: false, reason: 'Webhook signature mismatch' };
  }

  return { valid: true };
}
