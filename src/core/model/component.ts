import type { Bounds, Polygon } from '../math/polygon';
import type { ColorRole } from './palette';
import type { SizeClass } from './size';

export type ComponentFamily =
  | 'cockpit'
  | 'bridge'
  | 'hullSegment'
  | 'connector'
  | 'armor'
  | 'wing'
  | 'cargoContainer'
  | 'cargoBay'
  | 'engine'
  | 'thruster'
  | 'laser'
  | 'railgun'
  | 'miningLaser'
  | 'turret'
  | 'sensor'
  | 'antenna'
  | 'hangar'
  | 'mount';

export type ComponentParams = Record<string, number | string | boolean>;

/** A single filled polygon of a component ("grafische Komponentenbeschreibung"). */
export interface ShapeDef {
  poly: Polygon;
  color: ColorRole;
  /** -1 (black) .. 0 (palette color) .. 1 (white). */
  shade?: number;
  alpha?: number;
  /** Glowing shapes are drawn additively by renderers that support it. */
  glow?: boolean;
  /** Fixed color overriding the palette (e.g. red laser emitters). */
  rgb?: number;
}

export type AnchorKind = 'attach' | 'mount' | 'muzzle' | 'exhaust' | 'pivot' | 'front' | 'rear';

export interface ComponentAnchor {
  id: string;
  kind: AnchorKind;
  x: number;
  y: number;
  /** Facing direction in radians (component local, 0 = +x). */
  angle: number;
  /** Size class accepted at this anchor (for mounts). */
  size?: SizeClass;
  /** Edge width for front/rear connection anchors (half width in m). */
  halfWidth?: number;
}

/** Renderer independent component geometry in meters. */
export interface ComponentGeometry {
  key: string;
  family: ComponentFamily;
  size: SizeClass;
  shapes: ShapeDef[];
  /** Optional rotating part (turret head), coordinates relative to `pivot`. */
  head?: { pivot: { x: number; y: number }; shapes: ShapeDef[] };
  anchors: ComponentAnchor[];
  bounds: Bounds;
  /** Builder specific metadata, e.g. container count of a cargo bay. */
  meta?: Record<string, number>;
}

/** Placement of a component inside a ship (ship local meters, x = forward). */
export interface ComponentPlacement {
  family: ComponentFamily;
  size: SizeClass;
  params?: ComponentParams;
  x: number;
  y: number;
  rotation: number;
  /** Mirrors the component across its local x axis (for symmetric starboard parts). */
  mirrorY?: boolean;
  /** Draw order; lower values are drawn first. */
  z: number;
  /** Set for placements that represent a module slot. */
  slotId?: string;
}

/** Standard draw order layers. */
export const Z = {
  pylons: 2,
  pods: 3,
  wings: 5,
  thrusters: 8,
  engines: 10,
  hull: 20,
  armor: 24,
  cargo: 28,
  superstructure: 34,
  mount: 40,
  module: 44,
  turret: 50,
} as const;
