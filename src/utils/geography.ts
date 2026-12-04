/** Coordinates are optional facts, never a randomly generated location. */
export function hasCoordinates<T extends { lat?: number | null; lng?: number | null }>(
  value: T
): value is T & { lat: number; lng: number } {
  return typeof value.lat === 'number' && typeof value.lng === 'number' &&
    Number.isFinite(value.lat) && Number.isFinite(value.lng) &&
    Math.abs(value.lat) <= 90 && Math.abs(value.lng) <= 180;
}
