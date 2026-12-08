/**
 * Extending the framework with game specific data: a custom module, a custom
 * slot rule and a custom component family. Executed by tests/unit/examples.test.ts.
 */
import {
  ComponentLibrary,
  type ComponentBuilder,
  createDefaultModuleRegistry,
  type ModuleDefinition,
  ShipController,
  ShipGenerator,
} from '../src/core';

/** Heavy beam laser that only capital ships may carry. */
export const HEAVY_BEAM: ModuleDefinition = {
  id: 'laser-lanze-L',
  name: 'Lanzenlaser L',
  type: 'laser',
  size: 'L',
  external: true,
  mass: 140,
  price: 420_000,
  powerDraw: 6,
  priority: 4,
  stats: { damage: 180, cooldown: 1.4, energyPerShot: 90, range: 2400, projectileSpeed: 0 },
  requires: { minShipSize: 'L', roles: ['destroyer', 'battleship', 'carrier'] },
  visual: { component: 'laser', params: { barrels: 1 } },
  description: 'Schwerer Strahllaser für Großkampfschiffe.',
};

/** A radome (sensor dome on a base plate) as an additional component family. */
export const radomeBuilder: ComponentBuilder = (ctx) => {
  const r = ctx.u * 0.45;
  const dome: number[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    dome.push(Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7);
  }
  return {
    shapes: [
      { poly: [-r, -r, r, -r, r, r, -r, r], color: 'secondary' },
      { poly: dome, color: 'light', shade: 0.2 },
    ],
    anchors: [{ id: 'mount', kind: 'attach', x: -r, y: 0, angle: Math.PI }],
  };
};

export function runExtensionExample(): { canInstall: boolean; reason: string; families: string[]; radomeShapes: number } {
  const registry = createDefaultModuleRegistry();
  registry.register(HEAVY_BEAM);

  const library = new ComponentLibrary();
  library.register('radome', radomeBuilder);
  const radome = library.get('radome', 'M');

  const generator = new ShipGenerator(library, registry);
  const destroyer = ShipController.fromTemplate(generator.generate({ seed: 'lanze', role: 'destroyer', size: 'L' }), { registry, library });
  const slot = destroyer.definition.slots.find((s) => (s.kind === 'weapon' || s.kind === 'turret') && s.size !== 'S' && s.size !== 'M');
  const check = slot ? destroyer.canInstall(slot.id, HEAVY_BEAM.id) : { ok: false, reason: 'kein L-Waffenslot' };
  if (slot && check.ok) destroyer.install(slot.id, HEAVY_BEAM.id);
  return { canInstall: check.ok, reason: check.reason, families: library.families(), radomeShapes: radome.shapes.length };
}
