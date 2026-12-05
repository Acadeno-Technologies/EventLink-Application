import { Event } from '../types';

/**
 * Parses a registration close date/timestamp into an epoch ms timestamp.
 * Date-only values (YYYY-MM-DD or midnight ISO strings like YYYY-MM-DDT00:00:00.000Z)
 * remain open for the entire calendar day and expire only after 23:59:59.999 local time.
 */
function parseCloseEndTimestamp(closesAt?: string | null): number {
  if (!closesAt || typeof closesAt !== 'string') return NaN;
  const trimmed = closesAt.trim();
  if (!trimmed) return NaN;

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [year, month, day] = trimmed.split('-').map(Number);
    return new Date(year, month - 1, day, 23, 59, 59, 999).getTime();
  }

  const parsed = new Date(trimmed);
  if (isNaN(parsed.getTime())) return NaN;

  if (trimmed.includes('T00:00:00') && !trimmed.includes(':01')) {
    const datePart = trimmed.split('T')[0];
    const [year, month, day] = datePart.split('-').map(Number);
    return new Date(year, month - 1, day, 23, 59, 59, 999).getTime();
  }

  return parsed.getTime();
}

/**
 * Checks whether an event's registration is currently closed.
 * Automatically handles:
 * 1. Explicit status ('closed' / 'archived' / registration_status === 'closed')
 * 2. Auto-close strictly AFTER registration_closes_at date ends (after 23:59:59.999 of that date)
 * 3. Max capacity limit reached
 */
export const isEventRegistrationClosed = (
  event: Partial<Event> | null | undefined,
  currentRegistrationsCount?: number
): boolean => {
  if (!event) return false;

  // 1. Explicitly closed or archived by organizer
  if (event.status === 'closed' || event.status === 'archived' || event.registration_status === 'closed') {
    return true;
  }

  // 2. Auto-close strictly after registration_closes_at date has ended
  const closeTimestamp = parseCloseEndTimestamp(event.settings?.registration_closes_at);
  if (!isNaN(closeTimestamp) && Date.now() > closeTimestamp) {
    return true;
  }

  // 3. Check capacity limit if set
  const maxCap = event.settings?.max_registrations;
  if (
    typeof maxCap === 'number' &&
    maxCap > 0 &&
    typeof currentRegistrationsCount === 'number' &&
    currentRegistrationsCount >= maxCap
  ) {
    return true;
  }

  return false;
};

/**
 * Returns human-readable reason why registration is closed, or null if open.
 */
export const getEventClosedReason = (
  event: Partial<Event> | null | undefined,
  currentRegistrationsCount?: number
): string | null => {
  if (!event) return null;

  if (event.status === 'closed' || event.registration_status === 'closed') {
    return 'Registration has been closed by the organizer.';
  }

  if (event.status === 'archived') {
    return 'This event has ended and is no longer accepting registrations.';
  }

  const closesAt = event.settings?.registration_closes_at;
  const closeTimestamp = parseCloseEndTimestamp(closesAt);
  if (!isNaN(closeTimestamp) && Date.now() > closeTimestamp && closesAt) {
    return `Registration closed after ${closesAt.trim().split('T')[0]}.`;
  }

  const maxCap = event.settings?.max_registrations;
  if (
    typeof maxCap === 'number' &&
    maxCap > 0 &&
    typeof currentRegistrationsCount === 'number' &&
    currentRegistrationsCount >= maxCap
  ) {
    return `Event reached maximum registration capacity (${maxCap} participants).`;
  }

  return null;
};
