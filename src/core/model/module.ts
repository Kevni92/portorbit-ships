import type { ShipRole } from './roles';
import type { SizeClass } from './size';

export type ModuleType =
  | 'engine'
  | 'thruster'
  | 'laser'
  | 'railgun'
  | 'miningLaser'
  | 'reactor'
  | 'battery'
  | 'shieldGenerator'
  | 'fuelTank'
  | 'cargoHold'
  | 'hyperdrive'
  | 'sensor'
  | 'armor'
  | 'repairSystem'
  | 'hangar';

/** Slot kinds describe where a module is mounted. External kinds are visible on the hull. */
export type SlotKind = 'engine' | 'thruster' | 'weapon' | 'turret' | 'utility' | 'hangar' | 'internal';

export const EXTERNAL_SLOT_KINDS: readonly SlotKind[] = ['engine', 'thruster', 'weapon', 'turret', 'utility', 'hangar'];

/** Default mapping of slot kinds to accepted module types (data driven, may be overridden per registry). */
export const SLOT_ACCEPTS: Readonly<Record<SlotKind, readonly ModuleType[]>> = {
  engine: ['engine'],
  thruster: ['thruster'],
  weapon: ['laser', 'railgun', 'miningLaser'],
  turret: ['laser', 'railgun', 'miningLaser'],
  utility: ['sensor', 'miningLaser'],
  hangar: ['hangar'],
  internal: ['reactor', 'battery', 'shieldGenerator', 'fuelTank', 'cargoHold', 'hyperdrive', 'armor', 'repairSystem'],
};

export const WEAPON_TYPES: readonly ModuleType[] = ['laser', 'railgun', 'miningLaser'];

/**
 * Numeric performance values. Every value is optional; the equipment system sums or
 * combines the values it understands. Custom keys allow game specific extensions.
 */
export interface ModuleStats {
  /** Main thrust in kN. */
  thrust?: number;
  /** Maneuvering thrust in kN. */
  maneuverThrust?: number;
  /** Fuel consumption in units per second at full output. */
  fuelUse?: number;
  /** Power output in MW (reactors). */
  powerOutput?: number;
  /** Energy storage in MJ. */
  energyCapacity?: number;
  shieldCapacity?: number;
  /** Shield points per second while powered. */
  shieldRegen?: number;
  /** Seconds after a hit before regeneration resumes. */
  shieldDelay?: number;
  fuelCapacity?: number;
  /** Cargo volume in m³. */
  cargoCapacity?: number;
  /** Jump range in light years for the rated mass. */
  hyperRange?: number;
  hyperChargeTime?: number;
  /** Ship mass in t for which the hyperdrive reaches its nominal range. */
  hyperRatedMass?: number;
  sensorRange?: number;
  hullBonus?: number;
  /** Fraction of hull damage absorbed (0..0.8). */
  armorRating?: number;
  /** Hull points repaired per second. */
  repairRate?: number;
  damage?: number;
  /** Seconds between shots. */
  cooldown?: number;
  energyPerShot?: number;
  range?: number;
  /** Projectile speed in m/s; 0 = instant beam. */
  projectileSpeed?: number;
  /** Ore units per second. */
  miningRate?: number;
  hangarCapacity?: number;
  [custom: string]: number | undefined;
}

export interface ModuleRequirements {
  /** Restricts the module to these slot kinds (intersected with SLOT_ACCEPTS). */
  slotKinds?: SlotKind[];
  minShipSize?: SizeClass;
  maxShipSize?: SizeClass;
  roles?: ShipRole[];
  /** Maximum count of this module type on one ship. */
  maxPerShip?: number;
}

export interface ModuleVisual {
  /** Component family used for the visible representation. */
  component: string;
  params?: Record<string, number | string | boolean>;
}

/** Static, data driven module description ("Moduldefinition"). */
export interface ModuleDefinition {
  id: string;
  name: string;
  type: ModuleType;
  size: SizeClass;
  /** External modules are visible on the hull; internal modules are equipment only. */
  external: boolean;
  /** Mass in t. */
  mass: number;
  price: number;
  /** Continuous power draw in MW while active. */
  powerDraw: number;
  /** Default power priority; lower numbers are supplied first. */
  priority: number;
  stats: ModuleStats;
  requires?: ModuleRequirements;
  visual?: ModuleVisual;
  manufacturer?: string;
  description?: string;
  tags?: string[];
}

/** Concrete installed module ("Modulinstanz"). Fully serializable. */
export interface ModuleInstanceData {
  instanceId: string;
  definitionId: string;
  slotId: string;
  /** 0..1 wear / damage state; scales the module performance. */
  condition: number;
  /** User controlled activation switch. */
  enabled: boolean;
  priority: number;
  weaponGroup?: number;
}

/** Volatile per module runtime values, part of the ship runtime state. */
export interface ModuleRuntimeState {
  /** Whether the energy system currently supplies the module. */
  powered: boolean;
  cooldown: number;
  /** Continuous activity (mining laser beam, hyperdrive charge). */
  active: boolean;
  /** Current local head angle of turrets and rotating sensors (rad, relative to the slot facing). */
  aim?: number;
}
