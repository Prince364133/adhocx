/**
 * Stop-address sanitization helpers.
 *
 * Some clients submit a bare "lat,lng" pair (or nothing) as the address.
 * Those raw coordinate strings must never leak into notifications, offer
 * payloads, or trip records — they are meaningless to drivers and vendors.
 */

/** Matches strings that contain only a latitude/longitude pair. */
const COORDINATE_ONLY_REGEX =
  /^\s*-?\d{1,3}(?:\.\d+)?\s*,\s*-?\d{1,3}(?:\.\d+)?\s*$/;

export function isCoordinateOnlyAddress(value: unknown): boolean {
  return typeof value === 'string' && COORDINATE_ONLY_REGEX.test(value);
}

/**
 * Returns a human-presentable stop address. Falls back to [fallback] when the
 * value is empty or contains only raw coordinates.
 */
export function sanitizeStopAddress(
  address: unknown,
  fallback: string,
): string {
  const trimmed = typeof address === 'string' ? address.trim() : '';
  if (!trimmed || COORDINATE_ONLY_REGEX.test(trimmed)) {
    return fallback;
  }
  return trimmed;
}
