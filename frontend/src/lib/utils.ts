export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
  }).format(date);
}

export function formatPendingReason(reason: string | null | undefined): string {
  switch (reason) {
    case 'MANDATORY_PROVIDER_INACTIVE':
      return 'Mandatory provider inactive';
    case 'MANDATORY_PROVIDER_QUOTA_EXHAUSTED':
      return 'Mandatory provider quota exhausted';
    case 'INSUFFICIENT_ELIGIBLE_PROVIDERS':
      return 'Insufficient eligible providers';
    default:
      return reason || 'Awaiting eligible providers';
  }
}

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}
