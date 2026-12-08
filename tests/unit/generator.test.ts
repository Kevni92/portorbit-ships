import { describe, expect, it } from 'vitest';
import {
  ComponentLibrary,
  createDefaultModuleRegistry,
  generateShip,
  manualTemplates,
  pointInPolygon,
  ROLE_INFO,
  SHIP_ROLES,
  SIZE_CLASSES,
  SIZE_INFO,
  ShipController,
  ShipGenerator,
  type ShipTemplate,
} from '../../src/core';

const registry = createDefaultModuleRegistry();
const generator = new ShipGenerator(new ComponentLibrary(), registry);

function allCombos(): ShipTemplate[] {
  const out: ShipTemplate[] = [];
  for (const role of SHIP_ROLES) for (const size of SIZE_CLASSES) out.push(generator.generate({ seed: `combo-${role}-${size}`, role, size }));
  return out;
}

describe('ShipGenerator', () => {
  it('is deterministic for identical seeds and options', () => {
    const a = generateShip({ seed: 'alpha', role: 'frigate', size: 'L' });
    const b = generateShip({ seed: 'alpha', role: 'frigate', size: 'L' });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('produces different ships for different seeds', () => {
    const a = generateShip({ seed: 'alpha', role: 'corvette', size: 'M' });
    const b = generateShip({ seed: 'beta', role: 'corvette', size: 'M' });
    expect(JSON.stringify(a.definition.visual.hull)).not.toBe(JSON.stringify(b.definition.visual.hull));
  });

  it('resolves missing options from the seed', () => {
    const o = generator.resolveOptions({ seed: 'free' });
    expect(SHIP_ROLES).toContain(o.role);
    expect(ROLE_INFO[o.role].typicalSizes).toContain(o.size);
  });

  const combos = allCombos();

  it('generates every role in every size class with a plausible length', () => {
    for (const t of combos) {
      const info = SIZE_INFO[t.definition.sizeClass];
      expect(t.definition.dimensions.length, t.id).toBeGreaterThan(info.minLength * 0.75);
      expect(t.definition.dimensions.length, t.id).toBeLessThan(info.maxLength * 1.35);
      expect(t.definition.visual.hull.length).toBeGreaterThan(2);
    }
  });

  it('keeps slot ids unique and mirror partners consistent', () => {
    for (const t of combos) {
      const ids = t.definition.slots.map((s) => s.id);
      expect(new Set(ids).size, t.id).toBe(ids.length);
      for (const s of t.definition.slots) {
        if (!s.mirrorOf) continue;
        const m = t.definition.slots.find((x) => x.id === s.mirrorOf);
        expect(m, `${t.id}:${s.id}`).toBeDefined();
        expect(m!.y).toBeCloseTo(-s.y, 5);
        expect(m!.x).toBeCloseTo(s.x, 5);
      }
    }
  });

  it('places weapon, turret, utility and hangar slots on the hull outline', () => {
    for (const t of combos) {
      const outline = t.definition.visual.outline;
      for (const s of t.definition.slots) {
        if (!['weapon', 'turret', 'utility', 'hangar'].includes(s.kind)) continue;
        const inside = outline.some((poly) => pointInPolygon({ x: s.x, y: s.y }, poly));
        expect(inside, `${t.id}:${s.id} (${s.label ?? s.kind})`).toBe(true);
      }
    }
  });

  it('plans loadouts that are fully compatible and energy positive', () => {
    for (const t of combos) {
      const ship = ShipController.fromTemplate(t, { registry });
      expect(ship.warnings, t.id).toEqual([]);
      expect(ship.stats.energyProduction, t.id).toBeGreaterThan(0);
      expect(ship.stats.thrust, t.id).toBeGreaterThan(0);
      expect(ship.stats.maxShield, t.id).toBeGreaterThan(0);
    }
  });

  it('gives every cargo role a cargo hold', () => {
    for (const t of combos) {
      if (!['freighter', 'bulkFreighter', 'miner'].includes(t.definition.role)) continue;
      const ship = ShipController.fromTemplate(t, { registry });
      expect(ship.stats.cargoCapacity, t.id).toBeGreaterThan(0);
    }
  });

  it('builds the manual templates with the same rule system', () => {
    const list = manualTemplates(new ComponentLibrary(), registry);
    expect(list.length).toBeGreaterThanOrEqual(3);
    for (const t of list) {
      expect(t.source).toBe('manual');
      const ship = ShipController.fromTemplate(t, { registry });
      expect(ship.warnings, t.id).toEqual([]);
    }
  });
});
