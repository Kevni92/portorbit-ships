import type { ModuleDefinition, ModuleStats, ModuleType, ModuleVisual, ModuleRequirements } from '../model/module';
import { SIZE_CLASSES, type SizeClass } from '../model/size';
import { ModuleRegistry } from './ModuleRegistry';

type PerSize = readonly [number, number, number, number];

interface ModuleSeries {
  id: string;
  name: string;
  type: ModuleType;
  external: boolean;
  priority: number;
  mass: PerSize;
  price: PerSize;
  powerDraw: PerSize;
  stats: Partial<Record<keyof ModuleStats, PerSize>>;
  visual?: ModuleVisual;
  requires?: ModuleRequirements;
  description: string;
  tags?: string[];
  sizes?: readonly SizeClass[];
}

const ROMAN: Record<SizeClass, string> = { S: 'S', M: 'M', L: 'L', H: 'H' };

/**
 * Data table of the standard modules. Every series is expanded to one definition
 * per size class. Values are plain data and can be replaced or extended by games.
 */
export const DEFAULT_MODULE_SERIES: readonly ModuleSeries[] = [
  {
    id: 'engine-ion', name: 'Ionentriebwerk', type: 'engine', external: true, priority: 3,
    mass: [4, 30, 300, 4000], price: [8e3, 4e4, 2.6e5, 2e6], powerDraw: [4, 14, 50, 220],
    stats: { thrust: [1200, 4000, 15000, 80000], fuelUse: [0.25, 0.9, 3.2, 14] },
    visual: { component: 'engine' }, description: 'Effizienter Standardantrieb mit moderatem Schub.',
  },
  {
    id: 'engine-fusion', name: 'Fusionsfackel', type: 'engine', external: true, priority: 3,
    mass: [5, 36, 360, 4800], price: [1.3e4, 6.5e4, 4e5, 3.1e6], powerDraw: [2.5, 9, 30, 130],
    stats: { thrust: [1650, 5400, 20500, 108000], fuelUse: [0.45, 1.6, 5.8, 25] },
    visual: { component: 'engine', params: { variant: 'torch' } }, description: 'Hoher Schub, hoher Treibstoffverbrauch.',
  },
  {
    id: 'thruster-rcs', name: 'Manövriertriebwerk', type: 'thruster', external: true, priority: 2,
    mass: [0.5, 4, 40, 500], price: [1.5e3, 7e3, 4.5e4, 3e5], powerDraw: [0.5, 2, 8, 30],
    stats: { maneuverThrust: [200, 2000, 20000, 300000], fuelUse: [0.02, 0.08, 0.3, 1.2] },
    visual: { component: 'thruster' }, description: 'Lagekontrolle und Seitenschub.',
  },
  {
    id: 'laser-pulse', name: 'Pulslaser', type: 'laser', external: true, priority: 4,
    mass: [1.5, 10, 90, 1200], price: [6e3, 3e4, 1.8e5, 1.2e6], powerDraw: [0.2, 0.8, 3, 12],
    stats: { damage: [8, 28, 96, 320], cooldown: [0.22, 0.35, 0.6, 0.9], energyPerShot: [3, 10, 36, 120], range: [700, 1100, 1700, 2600], projectileSpeed: [0, 0, 0, 0] },
    visual: { component: 'laser' }, description: 'Energiewaffe mit sofortiger Trefferwirkung, stark gegen Schilde.',
  },
  {
    id: 'railgun', name: 'Railgun', type: 'railgun', external: true, priority: 4,
    mass: [3, 20, 180, 2400], price: [1e4, 5e4, 3e5, 2.2e6], powerDraw: [0.3, 1, 4, 16],
    stats: { damage: [22, 80, 280, 950], cooldown: [0.9, 1.3, 2, 3], energyPerShot: [8, 28, 100, 340], range: [1400, 2200, 3400, 5200], projectileSpeed: [1600, 1800, 2000, 2300] },
    visual: { component: 'railgun' }, description: 'Kinetisches Projektil, stark gegen Hüllen.',
  },
  {
    id: 'mining-laser', name: 'Bergbaulaser', type: 'miningLaser', external: true, priority: 5,
    mass: [2, 12, 110, 1500], price: [7e3, 3.2e4, 1.9e5, 1.3e6], powerDraw: [6, 22, 80, 300],
    stats: { miningRate: [1.5, 5, 18, 60], range: [180, 300, 500, 800], damage: [2, 6, 20, 60] },
    visual: { component: 'miningLaser' }, description: 'Kontinuierlicher Abbaustrahl für Asteroiden.',
  },
  {
    id: 'sensor-dish', name: 'Sensorschüssel', type: 'sensor', external: true, priority: 1,
    mass: [0.8, 5, 40, 500], price: [4e3, 1.8e4, 1e5, 6e5], powerDraw: [1, 3, 10, 35],
    stats: { sensorRange: [2500, 4000, 6500, 10000] },
    visual: { component: 'sensor' }, description: 'Aktive Radarschüssel für mittlere Reichweiten.',
  },
  {
    id: 'sensor-array', name: 'Langstreckenantenne', type: 'sensor', external: true, priority: 1,
    mass: [1, 6, 50, 600], price: [7e3, 3e4, 1.6e5, 9e5], powerDraw: [1.4, 4.2, 14, 50],
    stats: { sensorRange: [3300, 5200, 8500, 13000] },
    visual: { component: 'antenna' }, description: 'Passive Antennengruppe mit großer Reichweite.',
  },
  {
    id: 'hangar-bay', name: 'Hangarmodul', type: 'hangar', external: true, priority: 6,
    mass: [3, 30, 260, 3000], price: [2e4, 9e4, 5e5, 3e6], powerDraw: [0.5, 2, 8, 30],
    stats: { hangarCapacity: [1, 2, 6, 16] },
    visual: { component: 'hangar' }, description: 'Start- und Landebucht für Beiboote und Jäger.',
  },
  {
    id: 'reactor-fission', name: 'Spaltreaktor', type: 'reactor', external: false, priority: 0,
    mass: [6, 40, 380, 5000], price: [9e3, 4.5e4, 2.8e5, 2e6], powerDraw: [0, 0, 0, 0],
    stats: { powerOutput: [24, 90, 360, 1400] }, description: 'Zuverlässige Grundlastversorgung.',
  },
  {
    id: 'reactor-fusion', name: 'Fusionsreaktor', type: 'reactor', external: false, priority: 0,
    mass: [5, 34, 330, 4400], price: [2e4, 1e5, 6e5, 4.5e6], powerDraw: [0, 0, 0, 0],
    stats: { powerOutput: [36, 135, 540, 2100] }, description: 'Hohe Leistungsdichte, teuer.',
  },
  {
    id: 'battery', name: 'Kondensatorbank', type: 'battery', external: false, priority: 0,
    mass: [2, 12, 100, 1300], price: [3e3, 1.4e4, 8e4, 5e5], powerDraw: [0, 0, 0, 0],
    stats: { energyCapacity: [120, 480, 1900, 7600] }, description: 'Puffert Energie für Waffensalven.',
  },
  {
    id: 'shield-standard', name: 'Schildgenerator', type: 'shieldGenerator', external: false, priority: 1,
    mass: [3, 20, 180, 2300], price: [1e4, 5e4, 3e5, 2e6], powerDraw: [8, 28, 100, 380],
    stats: { shieldCapacity: [80, 320, 1300, 5200], shieldRegen: [8, 26, 90, 300], shieldDelay: [2.5, 3, 3.5, 4] },
    description: 'Ausgewogener Deflektorschild.',
  },
  {
    id: 'shield-hardened', name: 'Gehärteter Schild', type: 'shieldGenerator', external: false, priority: 1,
    mass: [4, 26, 230, 3000], price: [1.6e4, 8e4, 4.6e5, 3e6], powerDraw: [9, 32, 115, 430],
    stats: { shieldCapacity: [120, 480, 1950, 7800], shieldRegen: [5.5, 18, 63, 210], shieldDelay: [3.5, 4, 4.5, 5] },
    description: 'Hohe Kapazität, langsame Regeneration.',
  },
  {
    id: 'fuel-tank', name: 'Treibstofftank', type: 'fuelTank', external: false, priority: 9,
    mass: [1.5, 8, 60, 700], price: [1.5e3, 6e3, 3.5e4, 2e5], powerDraw: [0, 0, 0, 0],
    stats: { fuelCapacity: [60, 240, 960, 3840] }, description: 'Zusätzliches Treibstoffvolumen.',
  },
  {
    id: 'cargo-hold', name: 'Frachtraum', type: 'cargoHold', external: false, priority: 9,
    mass: [2, 10, 80, 900], price: [2e3, 8e3, 4.5e4, 2.5e5], powerDraw: [0, 0, 0, 0],
    stats: { cargoCapacity: [12, 60, 320, 1600] }, description: 'Interne Frachtzelle.',
  },
  {
    id: 'hyperdrive', name: 'Hyperantrieb', type: 'hyperdrive', external: false, priority: 2,
    mass: [3, 22, 200, 2600], price: [2.5e4, 1.2e5, 7e5, 5e6], powerDraw: [10, 40, 160, 600],
    stats: { hyperRange: [6, 7, 8, 9], hyperChargeTime: [4, 6, 8, 10], hyperRatedMass: [45, 520, 6500, 95000] },
    requires: { maxPerShip: 1 }, description: 'Überlichtsprung; Reichweite sinkt mit der Schiffsmasse.',
  },
  {
    id: 'armor-plating', name: 'Verbundpanzerung', type: 'armor', external: false, priority: 9,
    mass: [8, 50, 500, 7000], price: [5e3, 2.5e4, 1.5e5, 1e6], powerDraw: [0, 0, 0, 0],
    stats: { hullBonus: [40, 180, 800, 3600], armorRating: [0.1, 0.12, 0.15, 0.18] },
    description: 'Erhöht Hüllenpunkte und reduziert Hüllenschaden.',
  },
  {
    id: 'repair-drones', name: 'Reparaturdrohnen', type: 'repairSystem', external: false, priority: 6,
    mass: [1.5, 9, 80, 1000], price: [1.2e4, 6e4, 3.5e5, 2.4e6], powerDraw: [3, 10, 36, 140],
    stats: { repairRate: [0.8, 3, 10, 35] }, description: 'Repariert die Hülle langsam während des Flugs.',
  },
];

export function expandModuleSeries(series: readonly ModuleSeries[]): ModuleDefinition[] {
  const out: ModuleDefinition[] = [];
  for (const s of series) {
    for (const size of s.sizes ?? SIZE_CLASSES) {
      const i = SIZE_CLASSES.indexOf(size);
      const stats: ModuleStats = {};
      for (const [k, v] of Object.entries(s.stats)) if (v) stats[k] = v[i] as number;
      out.push({
        id: `${s.id}-${size}`,
        name: `${s.name} ${ROMAN[size]}`,
        type: s.type,
        size,
        external: s.external,
        mass: s.mass[i] as number,
        price: s.price[i] as number,
        powerDraw: s.powerDraw[i] as number,
        priority: s.priority,
        stats,
        ...(s.visual ? { visual: s.visual } : {}),
        ...(s.requires ? { requires: s.requires } : {}),
        description: s.description,
        tags: [s.id, ...(s.tags ?? [])],
      });
    }
  }
  return out;
}

export function createDefaultModuleRegistry(): ModuleRegistry {
  return new ModuleRegistry(expandModuleSeries(DEFAULT_MODULE_SERIES));
}

/** Module id helper: `moduleId('laser-pulse', 'M')` -> `laser-pulse-M`. */
export const moduleId = (series: string, size: SizeClass): string => `${series}-${size}`;
