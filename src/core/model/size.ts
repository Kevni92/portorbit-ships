export type SizeClass = 'S' | 'M' | 'L' | 'H';

export const SIZE_CLASSES: readonly SizeClass[] = ['S', 'M', 'L', 'H'];

export interface SizeClassInfo {
  readonly id: SizeClass;
  readonly label: string;
  readonly index: number;
  /** Typical overall ship length range in meters. */
  readonly minLength: number;
  readonly maxLength: number;
  /**
   * Module base unit in meters. All parametric components are dimensioned in
   * multiples of this unit, which keeps a whole size class visually coherent.
   */
  readonly unit: number;
  /** Snap step in meters used by the generator for all coordinates and extents. */
  readonly grid: number;
}

export const SIZE_INFO: Readonly<Record<SizeClass, SizeClassInfo>> = {
  S: { id: 'S', label: 'Small', index: 0, minLength: 15, maxLength: 30, unit: 1, grid: 0.25 },
  M: { id: 'M', label: 'Medium', index: 1, minLength: 30, maxLength: 80, unit: 2.5, grid: 0.5 },
  L: { id: 'L', label: 'Large', index: 2, minLength: 80, maxLength: 250, unit: 6.5, grid: 1 },
  H: { id: 'H', label: 'Huge', index: 3, minLength: 250, maxLength: 800, unit: 17, grid: 2 },
};

export const sizeIndex = (s: SizeClass): number => SIZE_INFO[s].index;

export function sizeFromIndex(i: number): SizeClass {
  const clamped = Math.max(0, Math.min(3, Math.round(i)));
  return SIZE_CLASSES[clamped] as SizeClass;
}

export function smallerSize(s: SizeClass, steps = 1): SizeClass {
  return sizeFromIndex(sizeIndex(s) - steps);
}

export function isSizeClass(v: unknown): v is SizeClass {
  return v === 'S' || v === 'M' || v === 'L' || v === 'H';
}
