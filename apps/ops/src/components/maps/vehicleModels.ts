export type VehicleModelKey = 'suv' | 'sedan' | 'generic';

export const VEHICLE_CATEGORY_MODEL_MAP: Record<string, VehicleModelKey> = {
  SUV: 'suv',
  'SPORT UTILITY': 'suv',
  'SPORT UTILITY VEHICLE': 'suv',
  MUV: 'suv',
  MPV: 'suv',
  VAN: 'suv',
  CROSSOVER: 'suv',
  XUV: 'suv',
  INNOVA: 'suv',
  CRYSTA: 'suv',
  ERTIGA: 'suv',
  XL6: 'suv',
  SCORPIO: 'suv',
  FORTUNER: 'suv',
  CARENS: 'suv',
  MARAZZO: 'suv',
  TAVERA: 'suv',
  TRAVELLER: 'suv',
  TEMPO: 'suv',
  SEDAN: 'sedan',
  SALOON: 'sedan',
  HATCHBACK: 'sedan',
  COMPACT: 'sedan',
  MINI: 'sedan',
  DZIRE: 'sedan',
  ETIOS: 'sedan',
  AMAZE: 'sedan',
  CITY: 'sedan',
  CIAZ: 'sedan',
  VERNA: 'sedan',
  AURA: 'sedan',
  XCENT: 'sedan',
  TIGOR: 'sedan',
  SWIFT: 'sedan',
  BALENO: 'sedan',
  GLANZA: 'sedan',
  INDIGO: 'sedan',
  WAGONR: 'sedan',
  CELERIO: 'sedan',
  I20: 'sedan',
  I10: 'sedan',
};

function normalizedWords(value?: string | null): string[] {
  return value
    ? value
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean)
    : [];
}

function containsWordSequence(words: string[], sequence: string[]): boolean {
  return words.some((_, start) => sequence.every((word, index) => words[start + index] === word));
}

export function resolveVehicleModelKey(category?: string | null, model?: string | null): VehicleModelKey {
  for (const candidate of [category, model]) {
    const words = normalizedWords(candidate);
    for (const [alias, key] of Object.entries(VEHICLE_CATEGORY_MODEL_MAP)) {
      if (containsWordSequence(words, normalizedWords(alias))) return key;
    }
  }
  return 'generic';
}
