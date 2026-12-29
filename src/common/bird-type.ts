export const BIRD_TYPES = [
  'broiler',
  'layer',
  'country',
  'kadaknath',
  'vanaraja',
  'giriraja',
] as const;

export type BirdType = (typeof BIRD_TYPES)[number];

export const DEFAULT_BIRD_TYPE: BirdType = 'broiler';

export function normalizeBirdType(value?: string | null): BirdType {
  const slug = String(value || '').trim().toLowerCase();
  return (BIRD_TYPES as readonly string[]).includes(slug) ? (slug as BirdType) : DEFAULT_BIRD_TYPE;
}
