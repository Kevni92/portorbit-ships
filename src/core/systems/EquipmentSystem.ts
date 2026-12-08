import type { ModuleDefinition, ModuleInstanceData } from '../model/module';
import type { ModuleSlot, ShipDefinition, ShipStats } from '../model/ship';
import { SIZE_INFO, sizeIndex } from '../model/size';
import type { ModuleRegistry } from '../registry/ModuleRegistry';

export type CompatibilityCode =
  | 'ok'
  | 'unknown-slot'
  | 'unknown-module'
  | 'slot-kind'
  | 'external-mismatch'
  | 'too-large'
  | 'ship-too-small'
  | 'ship-too-large'
  | 'role'
  | 'max-per-ship';

export interface CompatibilityResult {
  ok: boolean;
  code: CompatibilityCode;
  /** Human readable reason (German, suitable for UIs). */
  reason: string;
}

const OK: CompatibilityResult = { ok: true, code: 'ok', reason: '' };
const fail = (code: CompatibilityCode, reason: string): CompatibilityResult => ({ ok: false, code, reason });

/** A module that is installed into a slot, with its resolved definition. */
export interface InstalledModule {
  slot: ModuleSlot;
  def: ModuleDefinition;
  data: ModuleInstanceData;
}

/**
 * Checks whether `module` may be installed into `slot`. Replacing the current content of
 * the slot is allowed; `installed` maps slot ids to definition ids of the current loadout.
 */
export function checkCompatibility(
  ship: ShipDefinition,
  slot: ModuleSlot | undefined,
  module: ModuleDefinition | undefined,
  registry: ModuleRegistry,
  installed: ReadonlyMap<string, string> = new Map(),
): CompatibilityResult {
  if (!slot) return fail('unknown-slot', 'Der Slot existiert auf diesem Schiff nicht.');
  if (!module) return fail('unknown-module', 'Unbekanntes Modul.');
  const accepted = registry.slotAccepts[slot.kind];
  const req = module.requires;
  if (!accepted.includes(module.type) || (req?.slotKinds && !req.slotKinds.includes(slot.kind))) {
    return fail('slot-kind', `${module.name} passt nicht in einen Slot vom Typ „${slot.kind}“.`);
  }
  if (module.external !== slot.external) {
    return fail('external-mismatch', module.external ? 'Externe Module benötigen einen sichtbaren Montagepunkt.' : 'Interne Module können nur im Schiffsinneren verbaut werden.');
  }
  if (sizeIndex(module.size) > sizeIndex(slot.size)) {
    return fail('too-large', `Modulgröße ${module.size} ist zu groß für Slotgröße ${slot.size}.`);
  }
  if (req?.minShipSize && sizeIndex(ship.sizeClass) < sizeIndex(req.minShipSize)) {
    return fail('ship-too-small', `Benötigt mindestens Schiffsklasse ${req.minShipSize}.`);
  }
  if (req?.maxShipSize && sizeIndex(ship.sizeClass) > sizeIndex(req.maxShipSize)) {
    return fail('ship-too-large', `Nur bis Schiffsklasse ${req.maxShipSize} zulässig.`);
  }
  if (req?.roles && !req.roles.includes(ship.role)) {
    return fail('role', 'Für diese Schiffsrolle nicht zugelassen.');
  }
  if (req?.maxPerShip !== undefined) {
    let count = 0;
    for (const [slotId, defId] of installed) {
      if (slotId === slot.id) continue;
      if (registry.get(defId)?.type === module.type) count++;
    }
    if (count >= req.maxPerShip) return fail('max-per-ship', `Maximal ${req.maxPerShip}× ${module.type} pro Schiff.`);
  }
  return OK;
}

const sum = (mods: InstalledModule[], key: string): number =>
  mods.reduce((a, m) => a + (m.def.stats[key] ?? 0) * m.data.condition, 0);

/**
 * Derives all ship values from the definition and the installed, enabled modules.
 * Values scale with module condition, so damaged modules perform worse.
 */
export function computeStats(def: ShipDefinition, installed: Iterable<InstalledModule>, cargoMass = 0): ShipStats {
  const all = [...installed];
  const active = all.filter((m) => m.data.enabled && m.data.condition > 0);
  const of = (type: ModuleDefinition['type']): InstalledModule[] => active.filter((m) => m.def.type === type);
  const moduleMass = all.reduce((a, m) => a + m.def.mass, 0);
  const mass = Math.max(1, def.base.mass + moduleMass + cargoMass);
  const length = Math.max(1, def.dimensions.length);

  let armorKeep = 1 - def.base.armorRating;
  for (const m of of('armor')) armorKeep *= 1 - (m.def.stats.armorRating ?? 0) * m.data.condition;
  const armorRating = Math.min(0.8, 1 - armorKeep);

  const shields = of('shieldGenerator');
  const shieldDelay = shields.length ? Math.min(...shields.map((m) => m.def.stats.shieldDelay ?? 3)) : 3;

  const thrust = sum(of('engine'), 'thrust');
  const maneuverThrust = sum(of('thruster'), 'maneuverThrust');
  const acceleration = thrust / mass;
  const angularAcceleration = (6 * maneuverThrust) / (mass * length);

  const drive = of('hyperdrive')[0];
  let hyperRange = 0;
  let hyperChargeTime = 0;
  if (drive) {
    const rated = drive.def.stats.hyperRatedMass ?? mass;
    hyperRange = (drive.def.stats.hyperRange ?? 0) * Math.min(1.5, Math.max(0.3, rated / mass)) * drive.data.condition;
    hyperChargeTime = (drive.def.stats.hyperChargeTime ?? 5) / Math.max(0.25, drive.data.condition);
  }

  const sensors = of('sensor').map((m) => (m.def.stats.sensorRange ?? 0) * m.data.condition);
  const energyDemand = active.reduce((a, m) => a + m.def.powerDraw, 0);
  const price = Math.round(def.base.mass * 350 + all.reduce((a, m) => a + m.def.price, 0));

  return {
    mass: round(mass, 2),
    maxHull: Math.round(def.base.hull + sum(of('armor'), 'hullBonus')),
    armorRating: round(armorRating, 3),
    maxShield: round(sum(shields, 'shieldCapacity'), 1),
    shieldRegen: round(sum(shields, 'shieldRegen'), 2),
    shieldDelay,
    energyCapacity: round(def.base.energyCapacity + sum(of('battery'), 'energyCapacity'), 1),
    energyProduction: round(sum(of('reactor'), 'powerOutput'), 2),
    energyDemand: round(energyDemand, 2),
    thrust: round(thrust, 1),
    maneuverThrust: round(maneuverThrust, 1),
    acceleration: round(acceleration, 3),
    maxSpeed: thrust > 0 ? round(40 + acceleration * 4, 1) : round(Math.min(40, (maneuverThrust / mass) * 4), 1),
    turnRate: round(Math.min(3.5, Math.sqrt(angularAcceleration) * 1.2), 3),
    angularAcceleration: round(angularAcceleration, 3),
    fuelCapacity: round(def.base.fuelCapacity + sum(of('fuelTank'), 'fuelCapacity'), 1),
    fuelUse: round(sum(of('engine'), 'fuelUse'), 3),
    cargoCapacity: round(def.base.cargo + sum(of('cargoHold'), 'cargoCapacity'), 1),
    hyperRange: round(hyperRange, 2),
    hyperChargeTime: round(hyperChargeTime, 2),
    hyperFuelPerLy: round(def.base.fuelCapacity * 0.04, 2),
    strafeAcceleration: round((maneuverThrust * 0.5) / mass, 3),
    sensorRange: Math.round(Math.max(def.base.sensorRange, ...sensors)),
    repairRate: round(sum(of('repairSystem'), 'repairRate'), 2),
    price,
  };
}

/** Lists modules of the registry that fit into the slot. */
export function compatibleModules(ship: ShipDefinition, slot: ModuleSlot, registry: ModuleRegistry, installed?: ReadonlyMap<string, string>): ModuleDefinition[] {
  return [...registry].filter((m) => checkCompatibility(ship, slot, m, registry, installed).ok).sort((a, b) => a.type.localeCompare(b.type) || sizeIndex(a.size) - sizeIndex(b.size));
}

/** Module base unit of a size class; exposed for systems that need component scale. */
export const unitOf = (size: keyof typeof SIZE_INFO): number => SIZE_INFO[size].unit;

const round = (v: number, d: number): number => Math.round(v * 10 ** d) / 10 ** d;
