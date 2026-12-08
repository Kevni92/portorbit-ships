import { GENERATOR_VERSION, type GeneratorOptions, ShipGenerator } from '../generator/ShipGenerator';
import { COLOR_ROLES, type Palette } from '../model/palette';
import { EXTERNAL_SLOT_KINDS, type SlotKind } from '../model/module';
import { isShipRole } from '../model/roles';
import type { ShipDefinition, ShipInstanceData, ShipTemplate } from '../model/ship';
import { isSizeClass } from '../model/size';
import type { ModuleRegistry } from '../registry/ModuleRegistry';
import { checkCompatibility } from '../systems/EquipmentSystem';

export const SAVE_FORMAT = 'starforge-ships';
export const SAVE_VERSION = 1;

export type SaveKind = 'template' | 'ship' | 'recipe';

/** Compact form of a procedural ship: only seed and options; the ship is regenerated on load. */
export interface ShipRecipe {
  generatorVersion: number;
  options: GeneratorOptions;
  /** Optional loadout override (slotId -> module id). */
  loadout?: Record<string, string>;
}

export interface SaveFile<K extends SaveKind = SaveKind> {
  format: typeof SAVE_FORMAT;
  version: number;
  kind: K;
  data: K extends 'template' ? ShipTemplate : K extends 'ship' ? ShipInstanceData : ShipRecipe;
}

export class SerializationError extends Error {
  constructor(readonly problems: string[]) {
    super(`Ungültige Schiffsdaten: ${problems.slice(0, 5).join('; ')}${problems.length > 5 ? ` (+${problems.length - 5})` : ''}`);
    this.name = 'SerializationError';
  }
}

export function serializeTemplate(template: ShipTemplate, pretty = false): string {
  return JSON.stringify(wrap('template', template), null, pretty ? 2 : undefined);
}

export function serializeShip(data: ShipInstanceData, pretty = false): string {
  return JSON.stringify(wrap('ship', data), null, pretty ? 2 : undefined);
}

/** Stores a procedural template as seed + options (a few hundred bytes instead of the full geometry). */
export function serializeRecipe(template: ShipTemplate, pretty = false): string {
  const gen = template.definition.generator;
  if (!gen) throw new Error('Nur prozedural erzeugte Schiffe besitzen ein Rezept.');
  const options: GeneratorOptions = { seed: gen.seed, palette: template.palette.id };
  for (const [k, v] of Object.entries(gen.options)) if (v !== undefined) (options as Record<string, unknown>)[k] = v;
  const recipe: ShipRecipe = { generatorVersion: gen.version, options, loadout: template.loadout };
  return JSON.stringify(wrap('recipe', recipe), null, pretty ? 2 : undefined);
}

function wrap<K extends SaveKind>(kind: K, data: SaveFile<K>['data']): SaveFile<K> {
  return { format: SAVE_FORMAT, version: SAVE_VERSION, kind, data };
}

export interface ParseOptions {
  /** When given, module references are checked against this registry. */
  registry?: ModuleRegistry;
  /** Generator used to rebuild recipes. */
  generator?: ShipGenerator;
}

export type ParsedSave =
  | { kind: 'template'; template: ShipTemplate }
  | { kind: 'ship'; ship: ShipInstanceData }
  | { kind: 'recipe'; recipe: ShipRecipe; template: ShipTemplate };

/** Parses and validates any save file. Throws a `SerializationError` with all problems found. */
export function parseSave(json: string | unknown, opts: ParseOptions = {}): ParsedSave {
  let raw: unknown;
  try {
    raw = typeof json === 'string' ? JSON.parse(json) : json;
  } catch (e) {
    throw new SerializationError([`JSON nicht lesbar: ${(e as Error).message}`]);
  }
  if (!isObj(raw)) throw new SerializationError(['Wurzel ist kein Objekt']);
  const file = migrate(raw);
  const p: string[] = [];
  if (file['format'] !== SAVE_FORMAT) p.push(`format muss "${SAVE_FORMAT}" sein`);
  if (file['version'] !== SAVE_VERSION) p.push(`nicht unterstützte Version ${String(file['version'])}`);
  if (p.length) throw new SerializationError(p);
  const data = file['data'];
  switch (file['kind']) {
    case 'template': {
      validateTemplate(data, p, opts.registry);
      if (p.length) throw new SerializationError(p);
      return { kind: 'template', template: data as ShipTemplate };
    }
    case 'ship': {
      validateInstance(data, p, opts.registry);
      if (p.length) throw new SerializationError(p);
      return { kind: 'ship', ship: data as ShipInstanceData };
    }
    case 'recipe': {
      if (!isObj(data) || !isObj(data['options'])) throw new SerializationError(['data.options fehlt']);
      const recipe = data as unknown as ShipRecipe;
      if (recipe.generatorVersion !== GENERATOR_VERSION) {
        p.push(`Rezept wurde mit Generator v${String(recipe.generatorVersion)} erstellt, aktuell ist v${GENERATOR_VERSION} – das Schiff kann abweichen`);
      }
      const generator = opts.generator ?? new ShipGenerator(undefined, opts.registry);
      const template = generator.generate(recipe.options);
      if (recipe.loadout) {
        validateLoadout(recipe.loadout, template.definition, 'data.loadout', p, generator.registry);
        if (p.some((x) => x.startsWith('data.loadout'))) throw new SerializationError(p);
        template.loadout = { ...recipe.loadout };
      }
      return { kind: 'recipe', recipe, template };
    }
    default:
      throw new SerializationError([`unbekannte Art "${String(file['kind'])}"`]);
  }
}

/** Hook for future format versions. Version 1 needs no migration. */
function migrate(file: Record<string, unknown>): Record<string, unknown> {
  return file;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const SLOT_KINDS: readonly SlotKind[] = [...EXTERNAL_SLOT_KINDS, 'internal'];

export function validateDefinition(def: unknown, p: string[], path = 'definition'): def is ShipDefinition {
  const start = p.length;
  if (!isObj(def)) {
    p.push(`${path} fehlt`);
    return false;
  }
  if (typeof def['id'] !== 'string' || !def['id']) p.push(`${path}.id fehlt`);
  if (typeof def['name'] !== 'string') p.push(`${path}.name fehlt`);
  if (!isSizeClass(def['sizeClass'])) p.push(`${path}.sizeClass ungültig`);
  if (!isShipRole(def['role'])) p.push(`${path}.role ungültig`);
  const dim = def['dimensions'];
  if (!isObj(dim) || !isNum(dim['length']) || !isNum(dim['width']) || dim['length'] <= 0 || dim['width'] <= 0) p.push(`${path}.dimensions ungültig`);
  const base = def['base'];
  if (!isObj(base)) p.push(`${path}.base fehlt`);
  else for (const k of ['mass', 'hull', 'cargo', 'energyCapacity', 'fuelCapacity', 'sensorRange', 'armorRating']) if (!isNum(base[k])) p.push(`${path}.base.${k} ungültig`);
  const slots = def['slots'];
  if (!Array.isArray(slots)) p.push(`${path}.slots fehlt`);
  else {
    const ids = new Set<string>();
    slots.forEach((s: unknown, i) => {
      const sp = `${path}.slots[${i}]`;
      if (!isObj(s)) return void p.push(`${sp} ungültig`);
      if (typeof s['id'] !== 'string') p.push(`${sp}.id fehlt`);
      else if (ids.has(s['id'])) p.push(`${sp}.id "${s['id']}" doppelt`);
      else ids.add(s['id']);
      if (!SLOT_KINDS.includes(s['kind'] as SlotKind)) p.push(`${sp}.kind ungültig`);
      if (!isSizeClass(s['size'])) p.push(`${sp}.size ungültig`);
      if (typeof s['external'] !== 'boolean') p.push(`${sp}.external fehlt`);
      if (!isNum(s['x']) || !isNum(s['y']) || !isNum(s['angle'])) p.push(`${sp} Position ungültig`);
    });
  }
  const visual = def['visual'];
  if (!isObj(visual) || !Array.isArray(visual['hull']) || !Array.isArray(visual['outline']) || !isObj(visual['shield']) || !isObj(visual['bounds'])) {
    p.push(`${path}.visual unvollständig`);
  } else {
    (visual['hull'] as unknown[]).forEach((c, i) => {
      if (!isObj(c) || typeof c['family'] !== 'string' || !isSizeClass(c['size']) || !isNum(c['x']) || !isNum(c['y']) || !isNum(c['rotation']) || !isNum(c['z'])) {
        p.push(`${path}.visual.hull[${i}] ungültig`);
      }
    });
  }
  return p.length === start;
}

function validatePalette(pal: unknown, p: string[], path: string): void {
  if (!isObj(pal) || typeof pal['id'] !== 'string' || !isObj(pal['colors'])) return void p.push(`${path} ungültig`);
  const colors = pal['colors'];
  for (const r of COLOR_ROLES) if (!isNum(colors[r]) || (colors[r] as number) < 0 || (colors[r] as number) > 0xffffff) p.push(`${path}.colors.${r} ungültig`);
}

function validateLoadout(loadout: unknown, def: ShipDefinition, path: string, p: string[], registry?: ModuleRegistry): void {
  if (!isObj(loadout)) return void p.push(`${path} ungültig`);
  const entries = Object.entries(loadout);
  const installed = new Map(entries.filter((e): e is [string, string] => typeof e[1] === 'string'));
  for (const [slotId, defId] of entries) {
    const slot = def.slots.find((s) => s.id === slotId);
    if (!slot) p.push(`${path}: Slot "${slotId}" existiert nicht`);
    if (typeof defId !== 'string') p.push(`${path}.${slotId} ungültig`);
    else if (registry && !registry.has(defId)) p.push(`${path}.${slotId}: unbekanntes Modul "${defId}"`);
    else if (registry && slot) {
      const check = checkCompatibility(def, slot, registry.get(defId), registry, installed);
      if (!check.ok) p.push(`${path}.${slotId}: ${check.reason}`);
    }
  }
}

export function validateTemplate(t: unknown, p: string[], registry?: ModuleRegistry): t is ShipTemplate {
  const start = p.length;
  if (!isObj(t)) {
    p.push('data ist kein Objekt');
    return false;
  }
  if (typeof t['id'] !== 'string') p.push('data.id fehlt');
  if (typeof t['name'] !== 'string') p.push('data.name fehlt');
  if (t['source'] !== 'procedural' && t['source'] !== 'manual') p.push('data.source ungültig');
  validatePalette(t['palette'], p, 'data.palette');
  if (validateDefinition(t['definition'], p, 'data.definition')) validateLoadout(t['loadout'], t['definition'] as ShipDefinition, 'data.loadout', p, registry);
  return p.length === start;
}

export function validateInstance(s: unknown, p: string[], registry?: ModuleRegistry): s is ShipInstanceData {
  const start = p.length;
  if (!isObj(s)) {
    p.push('data ist kein Objekt');
    return false;
  }
  if (typeof s['id'] !== 'string') p.push('data.id fehlt');
  validatePalette(s['palette'], p, 'data.palette');
  const defOk = validateDefinition(s['definition'], p, 'data.definition');
  const modules = s['modules'];
  if (!Array.isArray(modules)) p.push('data.modules fehlt');
  else if (defOk) {
    const def = s['definition'] as ShipDefinition;
    const used = new Set<string>();
    modules.forEach((m: unknown, i) => {
      const mp = `data.modules[${i}]`;
      if (!isObj(m)) return void p.push(`${mp} ungültig`);
      const slotId = m['slotId'];
      if (typeof slotId !== 'string' || !def.slots.some((x) => x.id === slotId)) p.push(`${mp}.slotId unbekannt`);
      else if (used.has(slotId)) p.push(`${mp}: Slot "${slotId}" mehrfach belegt`);
      else used.add(slotId);
      if (typeof m['definitionId'] !== 'string') p.push(`${mp}.definitionId fehlt`);
      else if (registry && !registry.has(m['definitionId'])) p.push(`${mp}: unbekanntes Modul "${m['definitionId']}"`);
      if (typeof m['instanceId'] !== 'string') p.push(`${mp}.instanceId fehlt`);
      if (!isNum(m['condition']) || (m['condition'] as number) < 0 || (m['condition'] as number) > 1) p.push(`${mp}.condition ungültig`);
      if (typeof m['enabled'] !== 'boolean') p.push(`${mp}.enabled fehlt`);
      if (!isNum(m['priority'])) p.push(`${mp}.priority fehlt`);
    });
  }
  const st = s['state'];
  if (!isObj(st)) p.push('data.state fehlt');
  else {
    for (const k of ['time', 'angle', 'angularVelocity', 'hull', 'shield', 'energy', 'fuel', 'shieldRegenDelay']) if (!isNum(st[k])) p.push(`data.state.${k} ungültig`);
    for (const k of ['position', 'velocity']) {
      const v = st[k];
      if (!isObj(v) || !isNum(v['x']) || !isNum(v['y'])) p.push(`data.state.${k} ungültig`);
    }
    if (!Array.isArray(st['cargo'])) p.push('data.state.cargo fehlt');
    if (!isObj(st['modules']) || !isObj(st['controls']) || !isObj(st['hyperjump']) || !isObj(st['propulsion'])) p.push('data.state unvollständig');
    if (typeof st['destroyed'] !== 'boolean') p.push('data.state.destroyed fehlt');
  }
  return p.length === start;
}

/** Type guard for palettes from external sources. */
export function isPalette(v: unknown): v is Palette {
  const p: string[] = [];
  validatePalette(v, p, 'palette');
  return p.length === 0;
}
