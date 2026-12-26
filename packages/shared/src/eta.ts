import { CITY_CENTERS, CityCoords } from './types.js';

const EARTH_RADIUS_KM = 6371;
const AVERAGE_URBAN_SPEED_KMH = 22;
const HANDOFF_BUFFER_MINUTES = 3;
const MIN_TRAVEL_MINUTES = 5;
const MAX_LOCAL_DISTANCE_KM = 25;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Haversine great-circle distance in kilometers rounded to 2 decimals.
 */
export function haversineKm(from: CityCoords, to: CityCoords): number {
  const dLat = toRadians(to.lat - from.lat);
  const dLng = toRadians(to.lng - from.lng);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(from.lat)) *
      Math.cos(toRadians(to.lat)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const distance = EARTH_RADIUS_KM * c;
  return Math.round(distance * 100) / 100;
}

export function resolveUserCoords(city: string, lat?: number | null, lng?: number | null): CityCoords {
  if (typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)) {
    return { lat, lng };
  }
  return CITY_CENTERS[city] ?? CITY_CENTERS.Bengaluru;
}

/**
 * Deterministic travel time model:
 * travelMinutes = max(5, ceil((distanceKm / 22 km/h) * 60) + 3 min handoff)
 * For cross-city distances > 25km we cap display at reasonable demo bounds or flag real distance.
 */
export function calculateTravelMinutes(distanceKm: number): number {
  const effectiveKm = Math.min(Math.max(0, distanceKm), MAX_LOCAL_DISTANCE_KM);
  const rideMinutes = Math.ceil((effectiveKm / AVERAGE_URBAN_SPEED_KMH) * 60);
  return Math.max(MIN_TRAVEL_MINUTES, rideMinutes + HANDOFF_BUFFER_MINUTES);
}

/**
 * ETA = preparation time + distance-based travel time.
 */
export function calculateEta(
  prepMinutes: number,
  restaurantCoords: CityCoords,
  userCoords: CityCoords,
): { distanceKm: number; travelMinutes: number; etaMinutes: number } {
  const distanceKm = haversineKm(restaurantCoords, userCoords);
  const travelMinutes = calculateTravelMinutes(distanceKm);
  const etaMinutes = Math.max(0, Math.round(prepMinutes)) + travelMinutes;
  return { distanceKm, travelMinutes, etaMinutes };
}
