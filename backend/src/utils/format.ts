import crypto from 'crypto';

/**
 * Normalizes mobile numbers into a canonical E.164 format so equivalent formats
 * (e.g., "9876543210", "09876543210", "91-98765-43210", "+91 98765 43210")
 * deduplicate consistently under the unique (normalizedMobile, serviceId) index.
 */
export function normalizeMobileNumber(raw: string): string {
  if (!raw || typeof raw !== 'string') {
    throw new Error('Mobile number is required');
  }

  let cleaned = raw.trim().replace(/[\s().-]/g, '');

  if (cleaned.startsWith('00')) {
    cleaned = `+${cleaned.slice(2)}`;
  }

  // Indian 10-digit mobile number
  if (/^[6-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }

  // Indian 11-digit mobile number with leading 0
  if (/^0[6-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned.slice(1)}`;
  }

  // Indian 12-digit mobile number starting with 91 without +
  if (/^91[6-9]\d{9}$/.test(cleaned)) {
    return `+${cleaned}`;
  }

  // General international E.164 format (+ followed by 10-15 digits)
  if (/^\+[1-9]\d{9,14}$/.test(cleaned)) {
    return cleaned;
  }

  throw new Error('Invalid mobile number format. Enter a valid 10-digit or E.164 mobile number.');
}

export function generateReferenceId(prefix: string): string {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const random = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `${prefix}-${stamp}-${random}`;
}

export function addMonthsUtc(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const targetDay = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)
  ).getUTCDate();
  result.setUTCDate(Math.min(targetDay, lastDay));
  return result;
}
