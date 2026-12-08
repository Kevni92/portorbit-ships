import { ComponentLibrary } from '../components/ComponentLibrary';
import { Rng } from '../math/rng';
import { getPalette, PALETTES, type Palette } from '../model/palette';
import type { ShipTemplate } from '../model/ship';
import { createDefaultModuleRegistry } from '../registry/defaultModules';
import type { ModuleRegistry } from '../registry/ModuleRegistry';
import { buildShipDefinition, type HullBlueprint } from './blueprint';
import { defaultWeaponGroups, planLoadout } from './ShipGenerator';

/**
 * Hand made blueprints. They use exactly the same component library and assembly rules
 * as the procedural generator, which shows how designers can author fixed ship models.
 */
export const MANUAL_BLUEPRINTS: readonly { id: string; palette: string; description: string; blueprint: HullBlueprint }[] = [
  {
    id: 'manual-sperber',
    palette: 'navy-white',
    description: 'Handentworfener Abfangjäger mit Pfeilflügeln und zwei Bugwaffen.',
    blueprint: {
      name: 'Sperber',
      sizeClass: 'S',
      role: 'interceptor',
      family: 'aquila',
      variant: 7,
      sections: [
        { kind: 'engine', length: 4, w0: 2, w1: 2, style: 'engine' },
        { kind: 'hull', length: 7, w0: 2, w1: 1.75, accent: true },
        { kind: 'nose', length: 7.5, w0: 1.75, w1: 1.75, nose: 'needle', canopy: true },
      ],
      engines: { count: 2, size: 'S' },
      wings: [{ x: 2, root: 7, span: 4.75, sweep: -4, tip: 1.5, hardpoint: 'S' }],
      mounts: [{ kind: 'weapon', x: 12, y: -1, angle: 0, size: 'S', mirror: true, label: 'Bugwaffe' }],
      internal: ['S', 'S', 'S', 'S', 'S'],
      tags: ['manual'],
    },
  },
  {
    id: 'manual-packesel',
    palette: 'hazard',
    description: 'Robuster Werftfrachter mit zwei Containerreihen und Verteidigungsturm.',
    blueprint: {
      name: 'Packesel',
      sizeClass: 'M',
      role: 'freighter',
      family: 'meridian',
      variant: 3,
      sections: [
        { kind: 'engine', length: 8, w0: 6, w1: 6, style: 'engine' },
        { kind: 'cargo', length: 22, w0: 6, w1: 6, cargo: { rows: 2, cols: 4 } },
        { kind: 'hull', length: 9, w0: 6, w1: 4.5, style: 'deck', accent: true },
        { kind: 'nose', length: 8, w0: 4.5, w1: 4.5, nose: 'blunt', canopy: true },
      ],
      engines: { count: 2, size: 'M' },
      bridges: [{ x: 41, length: 5, w: 2.5 }],
      mounts: [
        { kind: 'turret', x: 34, y: 0, angle: 0, size: 'S', arc: 2.6 },
        { kind: 'utility', x: 4, y: 0, angle: 0, size: 'S', label: 'Sensor' },
      ],
      internal: ['M', 'M', 'M', 'M', 'S', 'S'],
      tags: ['manual'],
    },
  },
  {
    id: 'manual-bastion',
    palette: 'gunmetal',
    description: 'Gepanzerte Fregatte mit Doppelturm-Bewaffnung und seitlicher Panzerung.',
    blueprint: {
      name: 'Bastion',
      sizeClass: 'L',
      role: 'frigate',
      family: 'vanguard',
      variant: 11,
      sections: [
        { kind: 'engine', length: 22, w0: 16, w1: 16, style: 'engine' },
        { kind: 'hull', length: 40, w0: 16, w1: 16, style: 'armored' },
        { kind: 'hull', length: 30, w0: 16, w1: 12, style: 'ribbed', accent: true },
        { kind: 'nose', length: 22, w0: 12, w1: 12, nose: 'wedge' },
      ],
      engines: { count: 3, size: 'L' },
      armor: [
        { section: 1, from: 0.05, to: 0.95, thickness: 2.5 },
        { section: 2, from: 0.05, to: 0.95, thickness: 2 },
      ],
      bridges: [{ x: 46, length: 12, w: 6, tiers: 2 }],
      mounts: [
        { kind: 'turret', x: 70, y: 0, angle: 0, size: 'L', arc: 2.6 },
        { kind: 'turret', x: 28, y: 0, angle: 0, size: 'L', arc: 2.6 },
        { kind: 'turret', x: 60, y: -9, angle: 0, size: 'M', mirror: true, arc: 2.6 },
        { kind: 'weapon', x: 95, y: -4, angle: 0, size: 'M', mirror: true, label: 'Bugwaffe' },
        { kind: 'utility', x: 10, y: 0, angle: 0, size: 'M', label: 'Sensor' },
      ],
      internal: ['L', 'L', 'L', 'L', 'L', 'M', 'M', 'M'],
      tags: ['manual'],
    },
  },
];

/** Builds the hand made templates with planned default loadouts. */
export function manualTemplates(library = new ComponentLibrary(), registry: ModuleRegistry = createDefaultModuleRegistry()): ShipTemplate[] {
  return MANUAL_BLUEPRINTS.map(({ id, palette, description, blueprint }) => {
    const definition = buildShipDefinition(blueprint, library, { id });
    const loadout = planLoadout(definition, registry, 'standard', new Rng(`manual:${id}`));
    return {
      id,
      name: blueprint.name,
      description,
      definition,
      palette: getPalette(palette) ?? (PALETTES[0] as Palette),
      loadout,
      weaponGroups: defaultWeaponGroups(definition, loadout, registry),
      source: 'manual',
    };
  });
}
