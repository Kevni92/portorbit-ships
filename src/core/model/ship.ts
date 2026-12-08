import type { Vec2 } from '../math/vec2';
import type { ComponentPlacement } from './component';
import type { DesignFamilyId } from './families';
import type { ModuleInstanceData, ModuleRuntimeState, SlotKind } from './module';
import type { Palette } from './palette';
import type { ShipRole } from './roles';
import type { SizeClass } from './size';

/** Mount point for a module ("Modulslot"). Coordinates are ship local meters (x = forward). */
export interface ModuleSlot {
  id: string;
  kind: SlotKind;
  size: SizeClass;
  /** External slots are visible; internal slots only hold equipment. */
  external: boolean;
  x: number;
  y: number;
  /** Facing direction relative to ship forward (rad). */
  angle: number;
  /** Half angle of the firing / swivel arc (rad). */
  arc?: number;
  /** Symmetric partner slot. */
  mirrorOf?: string;
  label?: string;
}

export interface ShipVisualDefinition {
  /** Static hull components (without slot contents). */
  hull: ComponentPlacement[];
  /** Simplified outline polygons for hit tests and silhouettes. */
  outline: number[][];
  /** Shield ellipse in ship local coordinates. */
  shield: { cx: number; cy: number; rx: number; ry: number };
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

export interface ShipBaseStats {
  /** Structure mass in t (without modules). */
  mass: number;
  hull: number;
  /** Base cargo volume from cargo bays in m³. */
  cargo: number;
  energyCapacity: number;
  fuelCapacity: number;
  sensorRange: number;
  armorRating: number;
}

/** Hull blueprint ("Schiffsdefinition"): everything that is fixed for a ship model. */
export interface ShipDefinition {
  id: string;
  name: string;
  manufacturer: DesignFamilyId;
  sizeClass: SizeClass;
  role: ShipRole;
  /** Overall dimensions in meters. */
  dimensions: { length: number; width: number };
  base: ShipBaseStats;
  slots: ModuleSlot[];
  visual: ShipVisualDefinition;
  /** Provenance of procedurally generated definitions. */
  generator?: GeneratorProvenance;
  tags?: string[];
}

export interface GeneratorProvenance {
  seed: string;
  version: number;
  options: Record<string, string | number | undefined>;
}

/**
 * A ship template ("Schiffsvorlage") combines a definition with a default paint
 * scheme and loadout. Templates spawn concrete ship instances.
 */
export interface ShipTemplate {
  id: string;
  name: string;
  description?: string;
  definition: ShipDefinition;
  palette: Palette;
  /** slotId -> module definition id */
  loadout: Record<string, string>;
  weaponGroups?: Record<string, number>;
  source: 'procedural' | 'manual';
}

export interface CargoItem {
  itemId: string;
  quantity: number;
  /** Volume per unit in m³. */
  unitVolume: number;
  /** Mass per unit in t. */
  unitMass: number;
}

export type HyperjumpPhase = 'idle' | 'charging' | 'ready';

/** Volatile simulation state ("Laufzeitzustand"). */
export interface ShipRuntimeState {
  time: number;
  position: Vec2;
  velocity: Vec2;
  angle: number;
  angularVelocity: number;
  hull: number;
  shield: number;
  energy: number;
  fuel: number;
  cargo: CargoItem[];
  modules: Record<string, ModuleRuntimeState>;
  shieldRegenDelay: number;
  hyperjump: { phase: HyperjumpPhase; progress: number; distance: number };
  controls: ShipControls;
  /** Output actually produced this tick (after energy and fuel limits), for renderers. */
  propulsion: PropulsionOutput;
  destroyed: boolean;
}

export interface ShipControls {
  /** -1 (reverse) .. 1 (full forward) */
  throttle: number;
  /** -1 (port) .. 1 (starboard) */
  strafe: number;
  /** -1 (counter clockwise) .. 1 (clockwise) */
  turn: number;
  /** Automatic heading in rad, overrides `turn` when set. */
  targetHeading: number | null;
  /** Flight assist dampens drift and rotation when no input is given. */
  flightAssist: boolean;
  brake: boolean;
}

export interface PropulsionOutput {
  /** 0..1 main engine output. */
  main: number;
  /** Per thruster slot activation 0..1. */
  thrusters: Record<string, number>;
}

/** Concrete ship ("Schiffsinstanz"). Fully serializable. */
export interface ShipInstanceData {
  id: string;
  name: string;
  templateId?: string;
  definition: ShipDefinition;
  palette: Palette;
  modules: ModuleInstanceData[];
  state: ShipRuntimeState;
  faction?: string;
}

/** Derived values computed from definition and installed modules. */
export interface ShipStats {
  mass: number;
  maxHull: number;
  armorRating: number;
  maxShield: number;
  shieldRegen: number;
  shieldDelay: number;
  energyCapacity: number;
  energyProduction: number;
  /** Continuous draw if every enabled module is active. */
  energyDemand: number;
  thrust: number;
  maneuverThrust: number;
  acceleration: number;
  maxSpeed: number;
  /** Max angular velocity in rad/s. */
  turnRate: number;
  angularAcceleration: number;
  fuelCapacity: number;
  fuelUse: number;
  cargoCapacity: number;
  hyperRange: number;
  hyperChargeTime: number;
  /** Fuel consumed per light year. */
  hyperFuelPerLy: number;
  /** Lateral / reverse acceleration from maneuvering thrusters in m/s². */
  strafeAcceleration: number;
  sensorRange: number;
  repairRate: number;
  price: number;
}
