import { describe, expect, it } from 'vitest';
import {
  createDefaultModuleRegistry,
  generateShip,
  parseSave,
  SAVE_FORMAT,
  SerializationError,
  serializeRecipe,
  serializeShip,
  serializeTemplate,
  ShipController,
} from '../../src/core';

const registry = createDefaultModuleRegistry();
const template = generateShip({ seed: 'speicher', role: 'frigate', size: 'L' });

function problemsOf(input: unknown): string[] {
  try {
    parseSave(input as string, { registry });
  } catch (e) {
    expect(e).toBeInstanceOf(SerializationError);
    return (e as SerializationError).problems;
  }
  throw new Error('expected a SerializationError');
}

describe('serialization', () => {
  it('round-trips a template', () => {
    const parsed = parseSave(serializeTemplate(template, true), { registry });
    expect(parsed.kind).toBe('template');
    if (parsed.kind === 'template') expect(parsed.template).toEqual(JSON.parse(JSON.stringify(template)));
  });

  it('stores recipes compactly and regenerates the identical ship', () => {
    const json = serializeRecipe(template);
    expect(json.length).toBeLessThan(serializeTemplate(template).length / 4);
    const parsed = parseSave(json, { registry });
    expect(parsed.kind).toBe('recipe');
    if (parsed.kind === 'recipe') {
      expect(parsed.template.definition).toEqual(template.definition);
      expect(parsed.template.loadout).toEqual(template.loadout);
    }
  });

  it('restores a ship instance with modules, damage and cargo', () => {
    const ship = ShipController.fromTemplate(template, { registry, id: 'gespeichert' });
    ship.setThrottle(1);
    ship.update(1);
    ship.applyDamage(400, 'kinetic');
    const weapon = ship.definition.slots.find((s) => s.kind === 'weapon')!;
    ship.setModuleEnabled(weapon.id, false);
    ship.loadCargo('erz', 3);

    const parsed = parseSave(serializeShip(ship.toData()), { registry });
    expect(parsed.kind).toBe('ship');
    if (parsed.kind !== 'ship') return;
    const copy = ShipController.fromData(parsed.ship, { registry });
    expect(copy.warnings).toEqual([]);
    expect(copy.id).toBe('gespeichert');
    expect(copy.state).toEqual(ship.state);
    expect(copy.loadout()).toEqual(ship.loadout());
    expect(copy.getModule(weapon.id)?.data.enabled).toBe(false);
    expect(copy.stats).toEqual(ship.stats);

    copy.update(0.5);
    ship.update(0.5);
    expect(copy.state.position.x).toBeCloseTo(ship.state.position.x, 6);
    expect(copy.state.shield).toBeCloseTo(ship.state.shield, 6);
  });

  it('rejects broken files with readable problems', () => {
    expect(problemsOf('{kaputt')[0]).toMatch(/JSON nicht lesbar/);
    expect(problemsOf('[]')).toEqual(['Wurzel ist kein Objekt']);
    expect(problemsOf({ format: 'anders', version: 1, kind: 'template', data: {} })).toContain(`format muss "${SAVE_FORMAT}" sein`);
    expect(problemsOf({ format: SAVE_FORMAT, version: 99, kind: 'template', data: {} })[0]).toMatch(/Version 99/);
    expect(problemsOf({ format: SAVE_FORMAT, version: 1, kind: 'raumstation', data: {} })[0]).toMatch(/unbekannte Art/);
  });

  it('reports invalid geometry, unknown and incompatible modules of a template', () => {
    const geometry = JSON.parse(serializeTemplate(template));
    geometry.data.definition.dimensions.length = -5;
    expect(problemsOf(geometry)).toContain('data.definition.dimensions ungültig');

    const modules = JSON.parse(serializeTemplate(template));
    const [first, second] = template.definition.slots;
    modules.data.loadout[first!.id] = 'warpkern-X';
    modules.data.loadout[second!.id] = 'cargo-hold-H';
    const problems = problemsOf(modules);
    expect(problems.some((p) => p.includes('warpkern-X'))).toBe(true);
    expect(problems.some((p) => p.startsWith(`data.loadout.${second!.id}:`))).toBe(true);
  });

  it('rejects recipe loadouts that do not fit the regenerated ship', () => {
    const recipe = JSON.parse(serializeRecipe(template));
    const internal = template.definition.slots.find((s) => s.kind === 'internal')!;
    recipe.data.loadout[internal.id] = 'laser-pulse-S';
    expect(problemsOf(recipe).some((p) => p.startsWith('data.loadout'))).toBe(true);
  });
});
