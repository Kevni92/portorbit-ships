import { ComponentLibrary } from '../components/ComponentLibrary';
import { DESIGN_FAMILIES, DESIGN_FAMILY_IDS, type DesignFamilyId, type FamilyStyle } from '../model/families';
import type { ModuleDefinition } from '../model/module';
import { getPalette, PALETTES, type Palette } from '../model/palette';
import { ROLE_INFO, SHIP_ROLES, type ShipRole } from '../model/roles';
import type { ModuleSlot, ShipDefinition, ShipTemplate } from '../model/ship';
import { SIZE_INFO, smallerSize, type SizeClass } from '../model/size';
import { hashString, Rng } from '../math/rng';
import { createDefaultModuleRegistry, moduleId } from '../registry/defaultModules';
import type { ModuleRegistry } from '../registry/ModuleRegistry';
import {
  type BlueprintMount,
  type BlueprintSection,
  buildShipDefinition,
  type HullBlueprint,
  HullLayout,
  type SectionKind,
} from './blueprint';

export const GENERATOR_VERSION = 1;

export type HullShape = 'slim' | 'standard' | 'broad' | 'wedge' | 'block';
export const HULL_SHAPES: readonly HullShape[] = ['slim', 'standard', 'broad', 'wedge', 'block'];
export type LoadoutMode = 'standard' | 'empty' | 'random';

export interface GeneratorOptions {
  /** Same seed and options always produce the same ship. */
  seed?: string | number;
  size?: SizeClass;
  role?: ShipRole;
  family?: DesignFamilyId;
  hullShape?: HullShape | 'auto';
  /** Palette id, see PALETTES. */
  palette?: string;
  loadout?: LoadoutMode;
  name?: string;
}

export interface ResolvedGeneratorOptions {
  seed: string;
  size: SizeClass;
  role: ShipRole;
  family: DesignFamilyId;
  hullShape: HullShape;
  palette: string;
  loadout: LoadoutMode;
  name?: string;
}

const WIDTH_RATIO: Record<ShipRole, number> = {
  interceptor: 0.085,
  bomber: 0.13,
  corvette: 0.11,
  frigate: 0.1,
  destroyer: 0.085,
  battleship: 0.12,
  carrier: 0.13,
  courier: 0.08,
  scout: 0.075,
  miner: 0.13,
  freighter: 0.125,
  bulkFreighter: 0.1,
};

const SHAPE_WEIGHTS: Record<ShipRole, readonly (readonly [HullShape, number])[]> = {
  interceptor: [['slim', 3], ['standard', 3], ['wedge', 2]],
  bomber: [['broad', 3], ['standard', 2], ['block', 2]],
  corvette: [['standard', 3], ['wedge', 2], ['slim', 1], ['block', 1]],
  frigate: [['standard', 3], ['slim', 2], ['wedge', 1]],
  destroyer: [['slim', 3], ['standard', 2], ['wedge', 2]],
  battleship: [['broad', 3], ['block', 2], ['standard', 2]],
  carrier: [['standard', 2], ['broad', 2], ['block', 2]],
  courier: [['slim', 3], ['standard', 2], ['wedge', 1]],
  scout: [['slim', 3], ['standard', 2]],
  miner: [['broad', 2], ['block', 3], ['standard', 1]],
  freighter: [['block', 3], ['standard', 2], ['broad', 1]],
  bulkFreighter: [['block', 2], ['standard', 3], ['slim', 1]],
};

const FAMILY_WEIGHTS: Record<'combat' | 'civil' | 'utility', readonly (readonly [DesignFamilyId, number])[]> = {
  combat: [['aquila', 3], ['vanguard', 3], ['helion', 2], ['meridian', 1]],
  civil: [['meridian', 4], ['helion', 2], ['vanguard', 1], ['aquila', 1]],
  utility: [['meridian', 3], ['helion', 2], ['aquila', 2], ['vanguard', 2]],
};

const NAME_WORDS: Record<ShipRole, readonly string[]> = {
  interceptor: ['Falke', 'Sperber', 'Viper', 'Pfeil', 'Habicht', 'Wespe'],
  bomber: ['Hammer', 'Keiler', 'Donner', 'Amboss', 'Hornisse'],
  corvette: ['Lanze', 'Wächter', 'Degen', 'Wolf', 'Kobra'],
  frigate: ['Hellebarde', 'Sturmvogel', 'Paladin', 'Greif'],
  destroyer: ['Speer', 'Klinge', 'Harpune', 'Rapier'],
  battleship: ['Bastion', 'Koloss', 'Zitadelle', 'Titan', 'Monolith'],
  carrier: ['Horst', 'Ägis', 'Bienenstock', 'Arche', 'Nest'],
  courier: ['Kolibri', 'Merkur', 'Schwalbe', 'Komet'],
  scout: ['Luchs', 'Späher', 'Elster', 'Fuchs', 'Iris'],
  miner: ['Dachs', 'Maulwurf', 'Bohrer', 'Schürfer', 'Meißel'],
  freighter: ['Esel', 'Packer', 'Lastkahn', 'Karawane', 'Kontor'],
  bulkFreighter: ['Leviathan', 'Atlas', 'Mammut', 'Konvoi', 'Hanse'],
};

const FAMILY_CODE: Record<DesignFamilyId, string> = { aquila: 'AQ', vanguard: 'VG', helion: 'HX', meridian: 'MR' };

export interface RecipeContext {
  rng: Rng;
  size: SizeClass;
  role: ShipRole;
  u: number;
  lvl: number;
  /** Hull length (without protruding engines). */
  T: number;
  /** Reference half width. */
  W: number;
  family: DesignFamilyId;
  style: FamilyStyle;
  shape: HullShape;
  snap(v: number): number;
}

interface SectionSpec {
  kind: SectionKind;
  /** Length fraction of T (normalized afterwards). */
  f: number;
  /** Half width factors relative to W; w0 defaults to the previous section's w1. */
  w0?: number;
  w1: number;
  style?: string;
  accent?: boolean;
  nose?: BlueprintSection['nose'];
  canopy?: boolean;
  cargo?: { rows: number; cols?: number; fill?: number };
}

/** Mount planner keeping external modules inside the hull and free of overlaps. */
export class MountPlanner {
  private readonly occ: { x: number; y: number; r: number }[] = [];
  readonly mounts: BlueprintMount[] = [];

  constructor(private readonly layout: HullLayout) {}

  static turretRadius(size: SizeClass): number {
    const s = SIZE_INFO[size];
    return s.unit * (1 + s.index * 0.08) * 1.08;
  }

  block(x: number, y: number, r: number): void {
    this.occ.push({ x, y, r });
  }

  isFree(x: number, y: number, r: number): boolean {
    return this.occ.every((o) => Math.hypot(o.x - x, o.y - y) >= o.r + r);
  }

  fitsInside(x: number, y: number, r: number, margin = 0.95): boolean {
    if (x - r < 0 || x + r > this.layout.length) return false;
    const hw = Math.min(this.layout.halfWidthAt(x - r * 0.7), this.layout.halfWidthAt(x), this.layout.halfWidthAt(x + r * 0.7));
    return Math.abs(y) + r * margin <= hw;
  }

  /** Places a turret (pair); falls back to the next smaller size class once. */
  turret(x: number, yFrac: number, size: SizeClass, mirror = false, label?: string): boolean {
    for (const s of size === 'S' ? [size] : [size, smallerSize(size)]) {
      const r = MountPlanner.turretRadius(s);
      const hw = this.layout.halfWidthAt(x);
      const y = mirror ? -Math.max(r * 1.02, hw * yFrac) : 0;
      if (!this.fitsInside(x, y, r) || !this.isFree(x, y, r) || (mirror && !this.isFree(x, -y, r))) continue;
      this.block(x, y, r);
      if (mirror) this.block(x, -y, r);
      this.mounts.push({ kind: 'turret', x, y, angle: 0, size: s, mirror, arc: 2.6, ...(label ? { label } : {}) });
      return true;
    }
    return false;
  }

  /** Fixed forward mount (weapon / utility / hangar). Only the center has to be on the hull. */
  fixed(kind: BlueprintMount['kind'], x: number, yFrac: number, size: SizeClass, mirror = false, opts: { angle?: number; label?: string; arc?: number; r?: number } = {}): boolean {
    const r = opts.r ?? SIZE_INFO[size].unit * 0.75;
    const hw = this.layout.halfWidthAt(x);
    const y = mirror ? -hw * yFrac : 0;
    if (hw < r * 0.6 || Math.abs(y) > hw - r * 0.35) return false;
    if (!this.isFree(x, y, r) || (mirror && !this.isFree(x, -y, r))) return false;
    this.block(x, y, r);
    if (mirror) this.block(x, -y, r);
    this.mounts.push({ kind, x, y, angle: opts.angle ?? 0, size, mirror, ...(opts.arc !== undefined ? { arc: opts.arc } : {}), ...(opts.label ? { label: opts.label } : {}) });
    return true;
  }
}

interface Recipe {
  sections(c: RecipeContext): SectionSpec[];
  features(c: RecipeContext, layout: HullLayout, bp: HullBlueprint, mp: MountPlanner): void;
  /** Preferred engine count and the allowed width overhang of the engine block. */
  engines?: (c: RecipeContext) => { count: number; overhang?: number; size?: SizeClass };
}

const sectionByKind = (layout: HullLayout, kind: SectionKind, nth = 0): HullLayout['sections'][number] | undefined =>
  layout.sections.filter((s) => s.kind === kind)[nth];

function wingFor(c: RecipeContext, x: number, rootF: number, spanF: number, hardpoint: SizeClass | null): NonNullable<HullBlueprint['wings']>[number] {
  const root = c.snap(c.T * rootF);
  const span = c.snap(c.W * spanF);
  const kind = c.style.wing;
  const sweep = kind === 'swept' ? -root * 0.55 : kind === 'delta' ? -root * 0.82 : kind === 'straight' ? -root * 0.18 : root * 0.18;
  const tip = kind === 'delta' ? root * 0.16 : kind === 'straight' ? root * 0.62 : kind === 'forward' ? root * 0.42 : root * 0.34;
  return { x: c.snap(x), root, span, sweep: c.snap(sweep), tip: Math.max(c.u * 0.6, c.snap(tip)), hardpoint };
}

function bridgeFor(c: RecipeContext, layout: HullLayout, mp: MountPlanner, bp: HullBlueprint, xF: number, yF = 0, tiers?: number): void {
  const x = layout.length * xF;
  const hw = layout.halfWidthAt(x);
  const len = c.snap(Math.max(c.u * 2.2, c.T * (c.lvl >= 2 ? 0.1 : 0.13)));
  const w = Math.max(c.u * 0.6, Math.min(c.u * 1.6, hw * (yF !== 0 ? 0.3 : 0.5)));
  const y = -hw * yF;
  (bp.bridges ??= []).push({ x, y, length: len, w, ...(tiers ? { tiers } : {}) });
  mp.block(x, y, Math.max(len / 2, w) * 1.05);
}

function armorAlong(c: RecipeContext, bp: HullBlueprint, sections: number[]): void {
  const t = Math.max(c.u * 0.32, c.W * 0.07);
  for (const s of sections) (bp.armor ??= []).push({ section: s, from: 0.04, to: 0.96, thickness: c.snap(t) || t });
}

const RECIPES: Record<ShipRole, Recipe> = {
  interceptor: {
    sections: () => [
      { kind: 'engine', f: 0.2, w0: 0.8, w1: 0.85 },
      { kind: 'hull', f: 0.3, w1: 0.75, accent: true },
      { kind: 'nose', f: 0.5, w1: 0.75, canopy: true },
    ],
    engines: (c) => ({ count: c.rng.chance(0.5) ? 2 : 1, overhang: 1.15 }),
    features: (c, layout, bp, mp) => {
      bp.wings = [wingFor(c, c.T * 0.05, c.rng.range(0.36, 0.46), c.rng.range(1.5, 2.1), c.size)];
      if (c.lvl >= 1) mp.fixed('weapon', layout.length * 0.62, 0, smallerSize(c.size), false, { label: 'Bugwaffe' });
    },
  },
  bomber: {
    sections: (c) => [
      { kind: 'engine', f: 0.22, w0: 0.95, w1: 1 },
      { kind: 'hull', f: 0.4, w1: 0.95, style: 'armored', accent: c.rng.chance(0.5) },
      { kind: 'nose', f: 0.38, w1: 0.95, nose: c.style.nose === 'needle' ? 'blunt' : c.style.nose, canopy: true },
    ],
    engines: (c) => ({ count: c.lvl === 0 ? 2 : c.rng.pick([2, 3]), overhang: 1.05 }),
    features: (c, layout, bp, mp) => {
      bp.wings = [wingFor(c, c.T * 0.08, 0.3, c.rng.range(0.7, 1.0), null)];
      mp.fixed('weapon', layout.length * 0.58, 0.5, c.size, true, { label: 'Torpedorampe' });
      if (c.lvl >= 1) mp.turret(layout.length * 0.34, 0, smallerSize(c.size));
    },
  },
  corvette: {
    sections: (c) => [
      { kind: 'engine', f: 0.18, w0: 0.85, w1: 0.9 },
      { kind: 'hull', f: 0.34, w0: 1, w1: 1, accent: true },
      { kind: 'hull', f: 0.2, w1: 0.8, style: c.style.armorBands ? 'armored' : 'plain' },
      { kind: 'nose', f: 0.28, w1: 0.8 },
    ],
    engines: (c) => ({ count: c.rng.pick([1, 2]) }),
    features: (c, layout, bp, mp) => {
      if (c.rng.chance(0.6)) bp.wings = [wingFor(c, c.T * 0.1, 0.22, 0.55, null)];
      bridgeFor(c, layout, mp, bp, 0.5);
      mp.turret(layout.length * 0.33, 0, c.size);
      mp.fixed('weapon', layout.length * 0.7, 0.55, smallerSize(c.size), true);
      mp.fixed('utility', layout.length * 0.12, 0, smallerSize(c.size), false, { label: 'Sensor' });
    },
  },
  frigate: {
    sections: (c) => [
      { kind: 'engine', f: 0.14, w0: 0.85, w1: 0.9 },
      { kind: 'hull', f: 0.26, w0: 1, w1: 1, style: 'armored' },
      { kind: 'hull', f: 0.24, w1: 0.85, accent: true },
      { kind: 'nose', f: 0.36, w1: 0.85, canopy: c.lvl === 0 },
    ],
    engines: (c) => ({ count: c.rng.pick([2, 3]) }),
    features: (c, layout, bp, mp) => {
      armorAlong(c, bp, [1]);
      bridgeFor(c, layout, mp, bp, 0.5, 0, c.lvl >= 2 ? 2 : 1);
      mp.turret(layout.length * 0.33, 0, c.size);
      mp.turret(layout.length * 0.68, 0, c.size);
      mp.fixed('weapon', layout.length * 0.8, 0.45, smallerSize(c.size), true);
      mp.fixed('utility', layout.length * 0.1, 0, smallerSize(c.size), false, { label: 'Sensor' });
    },
  },
  destroyer: {
    sections: (c) => [
      { kind: 'engine', f: 0.14, w0: 0.9, w1: 0.95 },
      { kind: 'hull', f: 0.3, w0: 1, w1: 1, style: c.rng.pick(['plain', 'ribbed']), accent: true },
      { kind: 'hull', f: 0.22, w1: 0.8 },
      { kind: 'nose', f: 0.34, w1: 0.8, nose: c.style.nose === 'blunt' ? 'wedge' : c.style.nose },
    ],
    engines: (c) => ({ count: c.rng.pick([2, 3]) }),
    features: (c, layout, bp, mp) => {
      armorAlong(c, bp, [1, 2]);
      const rl = c.u * (2.8 + 0.45 * c.lvl);
      mp.fixed('weapon', layout.length - rl * 0.95, 0, c.size, false, { label: 'Spinal', arc: 0.05 });
      bridgeFor(c, layout, mp, bp, 0.2, 0, 2);
      mp.turret(layout.length * 0.6, 0, c.size);
      for (const f of [0.32, 0.47]) mp.turret(layout.length * f, 0.5, smallerSize(c.size), true);
      mp.fixed('utility', layout.length * 0.08, 0, smallerSize(c.size), false, { label: 'Sensor' });
    },
  },
  battleship: {
    sections: (c) => [
      { kind: 'engine', f: 0.12, w0: 0.85, w1: 0.9 },
      { kind: 'hull', f: 0.2, w0: 1, w1: 1, style: 'armored' },
      { kind: 'hull', f: 0.3, w0: 1.05, w1: 1.05, accent: true },
      { kind: 'hull', f: 0.14, w1: 0.8, style: c.style.armorBands ? 'armored' : 'plain' },
      { kind: 'nose', f: 0.24, w1: 0.8, nose: c.style.nose === 'needle' ? 'wedge' : c.style.nose },
    ],
    engines: (c) => ({ count: c.rng.pick([3, 4]) }),
    features: (c, layout, bp, mp) => {
      armorAlong(c, bp, [1, 2]);
      bridgeFor(c, layout, mp, bp, 0.46, 0, c.lvl >= 3 ? 3 : 2);
      for (const f of [0.3, 0.62, 0.78]) mp.turret(layout.length * f, 0, c.size);
      for (const f of [0.22, 0.38, 0.54, 0.7]) mp.turret(layout.length * f, 0.6, smallerSize(c.size), true);
      mp.fixed('utility', layout.length * 0.12, 0.45, smallerSize(c.size), true, { label: 'Sensor' });
    },
  },
  carrier: {
    sections: (c) => [
      { kind: 'engine', f: 0.12, w0: 0.8, w1: 0.85 },
      { kind: 'hull', f: 0.66, w0: 1, w1: 1, style: 'deck' },
      { kind: 'nose', f: 0.22, w1: 1, nose: c.style.nose === 'needle' ? 'blunt' : c.style.nose },
    ],
    engines: (c) => ({ count: c.rng.pick([2, 3]) }),
    features: (c, layout, bp, mp) => {
      const deck = sectionByKind(layout, 'hull');
      if (!deck) return;
      // Asymmetric island superstructure, typical for carriers.
      bridgeFor(c, layout, mp, bp, 0.56, 0.72, 2);
      const hs = smallerSize(c.size);
      const hu = SIZE_INFO[hs].unit;
      const bays = SIZE_INFO[hs].index >= 2 ? 2 : 1;
      const hw = hu * 1.25 * bays + hu * 0.15 * (bays - 1);
      const hr = Math.max(hu * 1.6, hw);
      const yF = Math.max(0.3, 1 - (hw * 1.15) / deck.w0);
      for (const f of [0.14, 0.4, 0.66]) mp.fixed('hangar', deck.x0 + deck.length * f, yF, hs, true, { r: hr });
      for (const f of [0.12, 0.88]) mp.turret(deck.x0 + deck.length * f, 0.35, smallerSize(c.size), true);
      if (c.rng.chance(0.6)) {
        bp.pods = [{ x: c.T * 0.02, length: c.snap(c.T * 0.3), halfWidth: c.snap(c.W * 0.32), y: c.snap(c.W * 1.55), engines: 1, engineSize: smallerSize(c.size) }];
      }
    },
  },
  courier: {
    sections: (c) => [
      { kind: 'engine', f: 0.26, w0: 1, w1: 1, style: 'engine' },
      { kind: 'hull', f: 0.26, w0: 0.8, w1: 0.7, accent: true },
      { kind: 'nose', f: 0.48, w1: 0.7, nose: 'needle', canopy: true },
    ],
    engines: () => ({ count: 2, overhang: 1.35 }),
    features: (c, layout, bp, mp) => {
      if (c.rng.chance(0.5)) bp.wings = [wingFor(c, c.T * 0.04, 0.26, 0.6, null)];
      mp.fixed('weapon', layout.length * 0.7, 0, smallerSize(c.size), false, { label: 'Bugwaffe' });
    },
  },
  scout: {
    sections: () => [
      { kind: 'engine', f: 0.18, w0: 0.7, w1: 0.8 },
      { kind: 'hull', f: 0.32, w0: 0.95, w1: 0.9 },
      { kind: 'nose', f: 0.5, w1: 0.9, canopy: true },
    ],
    engines: () => ({ count: 1, overhang: 1.2 }),
    features: (c, layout, bp, mp) => {
      bp.wings = [wingFor(c, c.T * 0.12, 0.3, c.rng.range(0.9, 1.3), null)];
      mp.fixed('utility', layout.length * 0.4, 0, c.size, false, { label: 'Radar', r: c.u * 0.6 });
      mp.fixed('utility', layout.length * 0.2, 0, smallerSize(c.size), false, { label: 'Antenne', angle: Math.PI, r: c.u * 0.5 });
      mp.fixed('weapon', layout.length * 0.72, 0, smallerSize(c.size), false, { label: 'Bugwaffe' });
    },
  },
  miner: {
    sections: (c) => {
      const out: SectionSpec[] = [
        { kind: 'engine', f: 0.2, w0: 0.85, w1: 0.9 },
        { kind: 'hull', f: 0.3, w0: 1, w1: 1, style: 'ribbed' },
      ];
      if (c.lvl >= 2) out.push({ kind: 'cargo', f: 0.2, w0: 1, w1: 1, cargo: { rows: c.lvl - 1, fill: 0.85 } });
      out.push({ kind: 'hull', f: 0.18, w0: 1.08, w1: 1.08, style: 'armored', accent: true });
      out.push({ kind: 'nose', f: 0.2, w1: 1, nose: c.rng.pick(['blunt', 'split'] as const) });
      return out;
    },
    engines: (c) => ({ count: c.lvl >= 2 ? 3 : 2 }),
    features: (c, layout, bp, mp) => {
      const front = layout.sections[layout.sections.length - 2];
      if (front) {
        const x = front.x1 - front.length * 0.2;
        mp.fixed('weapon', x, 0.55, c.size, true, { label: 'Abbaulaser', arc: 0.25 });
        if (c.lvl >= 1) mp.fixed('utility', x, 0, smallerSize(c.size), false, { label: 'Abbaulaser' });
      }
      bridgeFor(c, layout, mp, bp, 0.3);
      mp.fixed('utility', layout.length * 0.1, 0, smallerSize(c.size), false, { label: 'Sensor' });
    },
  },
  freighter: {
    sections: (c) => [
      { kind: 'engine', f: 0.16, w0: 0.85, w1: 0.9 },
      { kind: 'hull', f: 0.1, w1: 1 },
      { kind: 'cargo', f: 0.48, w0: 1, w1: 1, cargo: { rows: c.lvl >= 2 ? 2 : 1, fill: c.rng.range(0.75, 1) } },
      { kind: 'hull', f: 0.1, w0: 1, w1: 0.9, accent: true },
      { kind: 'nose', f: 0.16, w1: 0.9, nose: c.style.nose === 'needle' ? 'blunt' : c.style.nose },
    ],
    engines: (c) => ({ count: c.rng.pick([2, 3]) }),
    features: (c, layout, bp, mp) => {
      const fore = layout.sections[3];
      if (fore) bridgeFor(c, layout, mp, bp, (fore.x0 + fore.length * 0.5) / layout.length);
      mp.turret(layout.length * 0.2, 0, smallerSize(c.size));
    },
  },
  bulkFreighter: {
    sections: (c) => {
      const link: SectionKind = c.rng.chance(0.5) ? 'neck' : 'truss';
      const rows = c.lvl >= 3 ? 3 : 2;
      return [
        { kind: 'engine', f: 0.1, w0: 0.8, w1: 0.9 },
        { kind: 'hull', f: 0.07, w1: 1 },
        { kind: 'cargo', f: 0.23, w0: 1.05, w1: 1.05, cargo: { rows, fill: c.rng.range(0.8, 1) } },
        { kind: link, f: 0.035, w0: 0.4, w1: 0.4 },
        { kind: 'cargo', f: 0.23, w0: 1.05, w1: 1.05, cargo: { rows, fill: c.rng.range(0.6, 1) } },
        { kind: link, f: 0.035, w0: 0.4, w1: 0.4 },
        { kind: 'cargo', f: 0.2, w0: 1.05, w1: 1.05, cargo: { rows, fill: c.rng.range(0.7, 1) } },
        { kind: 'nose', f: 0.1, w0: 0.95, w1: 0.95, nose: 'blunt' },
      ];
    },
    engines: (c) => ({ count: c.lvl >= 3 ? 2 : 3 }),
    features: (c, layout, bp, mp) => {
      const aft = layout.sections[1];
      if (aft) bridgeFor(c, layout, mp, bp, (aft.x0 + aft.length * 0.5) / layout.length, 0, 2);
      bp.pods = [{ x: 0, length: c.snap(c.T * 0.17), halfWidth: c.snap(c.W * 0.36), y: c.snap(c.W * 1.5), engines: 1, engineSize: smallerSize(c.size) }];
      mp.turret(layout.length * 0.95, 0, smallerSize(c.size, 2));
    },
  },
};

function shapeFactor(shape: HullShape, pos: number): number {
  // Slim and broad are applied to the reference width; wedge and block vary along the hull.
  if (shape === 'wedge') return 1.22 - 0.42 * pos;
  if (shape === 'block') return 1.08;
  return 1;
}

/**
 * Procedural ship generator. All random decisions are drawn from forked RNG streams of
 * the seed, so a seed with identical options reproduces the identical ship.
 */
export class ShipGenerator {
  constructor(
    readonly library: ComponentLibrary = new ComponentLibrary(),
    readonly registry: ModuleRegistry = createDefaultModuleRegistry(),
  ) {}

  resolveOptions(o: GeneratorOptions = {}): ResolvedGeneratorOptions {
    const seed = String(o.seed ?? 'starforge');
    const rng = new Rng(`opts:${seed}`);
    const role = o.role ?? rng.fork('role').pick(SHIP_ROLES);
    const size = o.size ?? rng.fork('size').pick(ROLE_INFO[role].typicalSizes);
    const family = o.family ?? rng.fork('family').weighted(FAMILY_WEIGHTS[ROLE_INFO[role].category]);
    const hullShape = !o.hullShape || o.hullShape === 'auto' ? rng.fork('shape').weighted(SHAPE_WEIGHTS[role]) : o.hullShape;
    const palette = o.palette && getPalette(o.palette) ? o.palette : rng.fork('palette').pick(DESIGN_FAMILIES[family].defaultPalettes);
    return { seed, size, role, family, hullShape, palette, loadout: o.loadout ?? 'standard', ...(o.name ? { name: o.name } : {}) };
  }

  /** Builds only the blueprint (useful for inspection or manual tweaking before building). */
  blueprint(options: GeneratorOptions = {}): HullBlueprint {
    const o = this.resolveOptions(options);
    const rng = new Rng(`ship:${o.seed}:${o.role}:${o.size}:${o.family}:${o.hullShape}`);
    const info = SIZE_INFO[o.size];
    const style = DESIGN_FAMILIES[o.family].style;
    const bias = ROLE_INFO[o.role].lengthBias;
    const lRng = rng.fork('length');
    const t = Math.min(0.97, Math.max(0.03, bias + lRng.range(-0.14, 0.14)));
    // Interpolate in log space so the large classes do not cluster at their upper end.
    const L = Math.exp(Math.log(info.minLength) + (Math.log(info.maxLength) - Math.log(info.minLength)) * t);
    const snap = (v: number): number => Math.max(info.grid, Math.round(v / info.grid) * info.grid);
    const T = snap(L - info.unit * 1.6);
    const shapeMul = o.hullShape === 'slim' ? 0.8 : o.hullShape === 'broad' ? 1.22 : 1;
    const W = Math.max(info.unit * 1.25, snap(L * WIDTH_RATIO[o.role] * style.widthFactor * shapeMul * rng.fork('width').range(0.92, 1.08)));
    const ctx: RecipeContext = { rng: rng.fork('recipe'), size: o.size, role: o.role, u: info.unit, lvl: info.index, T, W, family: o.family, style, shape: o.hullShape, snap };
    const recipe = RECIPES[o.role];

    // Sections with jittered proportions, normalized to the hull length.
    const specs = recipe.sections(ctx);
    const jr = rng.fork('sections');
    const fr = specs.map((s) => s.f * (s.kind === 'neck' || s.kind === 'truss' ? 1 : jr.range(0.88, 1.12)));
    const fsum = fr.reduce((a, b) => a + b, 0);
    let x = 0;
    let prevW1 = W;
    const sections: BlueprintSection[] = specs.map((s, i) => {
      const length = snap((T * (fr[i] as number)) / fsum);
      const p0 = x / T;
      const p1 = (x + length) / T;
      x += length;
      const shape = (p: number): number => shapeFactor(o.hullShape, p);
      const w0 = s.w0 !== undefined ? snap(W * s.w0 * shape(p0)) : prevW1;
      const w1 = s.kind === 'nose' ? w0 : snap(W * s.w1 * shape(p1));
      prevW1 = w1;
      const sec: BlueprintSection = { kind: s.kind, length, w0, w1 };
      if (s.style) sec.style = s.style;
      if (s.accent) sec.accent = s.accent;
      if (s.nose) sec.nose = s.nose;
      if (s.canopy !== undefined) sec.canopy = s.canopy;
      if (s.kind === 'cargo') {
        const rows = s.cargo?.rows ?? 1;
        const cellW = (w0 * 0.78) / rows;
        const cols = s.cargo?.cols ?? Math.max(1, Math.round((length * 0.86) / (cellW * 2.3)));
        sec.cargo = { rows, cols, fill: s.cargo?.fill ?? 1 };
      }
      return sec;
    });
    const chamfer = o.hullShape === 'block' ? style.chamfer * 0.45 : o.hullShape === 'wedge' ? Math.min(0.6, style.chamfer * 1.2) : style.chamfer;
    const layout = new HullLayout(sections, chamfer);
    const name = o.name ?? this.makeName(o, rng.fork('name'));
    const bp: HullBlueprint = {
      name,
      sizeClass: o.size,
      role: o.role,
      family: o.family,
      variant: rng.fork('variant').int(0, 9999),
      chamfer,
      sections,
      internal: [],
      tags: [o.role, o.hullShape],
    };

    // Engines: as many as requested that fit on the stern edge, downsizing if necessary.
    const want = recipe.engines?.(ctx) ?? { count: 2 };
    const stern = sections[0] as BlueprintSection;
    const maxSpan = stern.w0 * 2 * (want.overhang ?? 1);
    let eSize: SizeClass = want.size ?? o.size;
    let count = want.count;
    for (;;) {
      const eu = SIZE_INFO[eSize].unit;
      const nozzles = SIZE_INFO[eSize].index <= 1 ? 1 : SIZE_INFO[eSize].index === 2 ? 2 : 3;
      const hw = (nozzles * eu * 1.24 + (nozzles - 1) * eu * 0.2) / 2 + eu * 0.24;
      while (count > 1 && count * hw * 2 * 1.06 > maxSpan) count--;
      if (count * hw * 2 <= maxSpan * 1.05 || eSize === 'S') break;
      eSize = smallerSize(eSize);
      count = want.count;
    }
    bp.engines = { count, size: eSize };

    const mp = new MountPlanner(layout);
    recipe.features(ctx, layout, bp, mp);
    bp.mounts = mp.mounts;
    const nInternal = 4 + info.index * 2;
    for (let i = 0; i < nInternal; i++) bp.internal.push(i < Math.ceil(nInternal * 0.6) ? o.size : smallerSize(o.size));
    return bp;
  }

  makeName(o: ResolvedGeneratorOptions, rng: Rng): string {
    const word = rng.pick(NAME_WORDS[o.role]);
    return `${word} ${FAMILY_CODE[o.family]}-${rng.int(2, 99)}${o.size === 'S' ? '' : o.size}`;
  }

  definition(options: GeneratorOptions = {}): ShipDefinition {
    const o = this.resolveOptions(options);
    const bp = this.blueprint(o);
    const optRecord: Record<string, string | number | undefined> = { size: o.size, role: o.role, family: o.family, hullShape: o.hullShape };
    return buildShipDefinition(bp, this.library, {
      id: `gen-${hashString(`${o.seed}|${o.size}|${o.role}|${o.family}|${o.hullShape}|${GENERATOR_VERSION}`)}`,
      generator: { seed: o.seed, version: GENERATOR_VERSION, options: optRecord },
    });
  }

  /** Generates a complete ship template (definition, paint scheme and loadout). */
  generate(options: GeneratorOptions = {}): ShipTemplate {
    const o = this.resolveOptions(options);
    const definition = this.definition(o);
    const palette = getPalette(o.palette) ?? (PALETTES[0] as Palette);
    const loadout = planLoadout(definition, this.registry, o.loadout, new Rng(`loadout:${o.seed}`));
    return {
      id: `${definition.id}-${o.palette}-${o.loadout}`,
      name: definition.name,
      description: `${ROLE_INFO[o.role].label} · ${DESIGN_FAMILIES[o.family].name}`,
      definition,
      palette,
      loadout,
      weaponGroups: defaultWeaponGroups(definition, loadout, this.registry),
      source: 'procedural',
    };
  }
}

/** Convenience wrapper around a shared default generator. */
let sharedGenerator: ShipGenerator | null = null;
export function generateShip(options: GeneratorOptions = {}): ShipTemplate {
  sharedGenerator ??= new ShipGenerator();
  return sharedGenerator.generate(options);
}

/** Picks the module series for an external slot. */
function externalModuleSeries(slot: ModuleSlot, role: ShipRole, mode: LoadoutMode, rng: Rng): string | null {
  const random = mode === 'random';
  switch (slot.kind) {
    case 'engine':
      return random ? rng.pick(['engine-ion', 'engine-fusion']) : role === 'interceptor' || role === 'courier' || role === 'bomber' ? 'engine-fusion' : 'engine-ion';
    case 'thruster':
      return 'thruster-rcs';
    case 'hangar':
      return 'hangar-bay';
    case 'utility':
      if (slot.label === 'Abbaulaser') return 'mining-laser';
      if (slot.label === 'Antenne') return 'sensor-array';
      return random ? rng.pick(['sensor-dish', 'sensor-array']) : 'sensor-dish';
    case 'weapon':
      if (slot.label === 'Abbaulaser' || role === 'miner') return 'mining-laser';
      if (slot.label === 'Spinal' || slot.label === 'Torpedorampe') return 'railgun';
      if (random) return rng.pick(['laser-pulse', 'railgun']);
      return role === 'bomber' ? 'railgun' : 'laser-pulse';
    case 'turret':
      if (random) return rng.pick(['laser-pulse', 'railgun']);
      if (role === 'battleship' || role === 'destroyer') return slot.y === 0 ? 'railgun' : 'laser-pulse';
      return 'laser-pulse';
    default:
      return null;
  }
}

function sustainedDraw(m: ModuleDefinition): number {
  const s = m.stats;
  switch (m.type) {
    case 'thruster':
      return m.powerDraw * 0.5;
    case 'hyperdrive':
      return m.powerDraw * 0.5;
    case 'laser':
    case 'railgun':
      return m.powerDraw + ((s.energyPerShot ?? 0) / Math.max(0.05, s.cooldown ?? 1)) * 0.35;
    default:
      return m.powerDraw;
  }
}

/**
 * Plans a consistent default loadout: every external slot gets a matching module,
 * internal slots receive role specific equipment, and reactors are added until the
 * energy production covers the expected demand.
 */
export function planLoadout(def: ShipDefinition, registry: ModuleRegistry, mode: LoadoutMode, rng: Rng): Record<string, string> {
  const loadout: Record<string, string> = {};
  if (mode === 'empty') return loadout;
  const pick = (series: string, size: SizeClass): string | null => {
    for (let s: SizeClass = size; ; s = smallerSize(s)) {
      if (registry.has(moduleId(series, s))) return moduleId(series, s);
      if (s === 'S') return null;
    }
  };
  for (const slot of def.slots) {
    if (!slot.external) continue;
    const series = externalModuleSeries(slot, def.role, mode, rng);
    const id = series ? pick(series, slot.size) : null;
    if (id) loadout[slot.id] = id;
  }

  const role = def.role;
  const category = ROLE_INFO[role].category;
  const military = category === 'combat';
  const reactor = military || role === 'courier' ? 'reactor-fusion' : 'reactor-fission';
  const shield = role === 'battleship' || role === 'bomber' || role === 'destroyer' ? 'shield-hardened' : 'shield-standard';
  const cargoRole = role === 'freighter' || role === 'bulkFreighter' || role === 'miner';
  const essentials: string[] = [reactor, shield, 'hyperdrive', ...(cargoRole ? ['cargo-hold'] : [])];
  const wishes: string[] = [...essentials, 'battery', 'fuel-tank'];
  const extras: string[] =
    role === 'freighter' || role === 'bulkFreighter'
      ? ['cargo-hold', 'cargo-hold', 'cargo-hold', 'fuel-tank']
      : role === 'miner'
        ? ['cargo-hold', 'cargo-hold', 'repair-drones']
        : role === 'battleship' || role === 'carrier'
          ? ['armor-plating', 'repair-drones', 'battery', 'armor-plating']
          : military
            ? ['armor-plating', 'battery', 'repair-drones']
            : ['fuel-tank', 'cargo-hold', 'battery'];
  const pool = mode === 'random' ? [...essentials, ...shuffle([...wishes.slice(essentials.length), ...extras], rng)] : [...wishes, ...extras];
  const internal = def.slots.filter((s) => s.kind === 'internal').sort((a, b) => sizeRank(b.size) - sizeRank(a.size));
  internal.forEach((slot, i) => {
    const series = pool[i % pool.length];
    const id = series ? pick(series, slot.size) : null;
    if (id) loadout[slot.id] = id;
  });

  // Energy balance: replace optional equipment by reactors until production suffices.
  const protectedTypes = new Set(['reactor', 'shieldGenerator', 'hyperdrive', ...(cargoRole ? ['cargoHold'] : [])]);
  for (let guard = 0; guard < internal.length; guard++) {
    let production = 0;
    let demand = 0;
    for (const id of Object.values(loadout)) {
      const m = registry.get(id);
      if (!m) continue;
      production += m.stats.powerOutput ?? 0;
      demand += sustainedDraw(m);
    }
    if (production >= demand * 1.05) break;
    const victim = [...internal].reverse().find((s) => {
      const m = loadout[s.id] ? registry.get(loadout[s.id] as string) : undefined;
      return !m || !protectedTypes.has(m.type);
    });
    if (!victim) break;
    const id = pick(reactor, victim.size);
    if (!id) break;
    loadout[victim.id] = id;
  }
  return loadout;
}

const sizeRank = (s: SizeClass): number => SIZE_INFO[s].index;

function shuffle<T>(arr: T[], rng: Rng): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [arr[i], arr[j]] = [arr[j] as T, arr[i] as T];
  }
  return arr;
}

/** Fixed weapons fire with group 1, turrets with group 2, mining lasers with group 3. */
export function defaultWeaponGroups(def: ShipDefinition, loadout: Record<string, string>, registry: ModuleRegistry): Record<string, number> {
  const groups: Record<string, number> = {};
  for (const slot of def.slots) {
    const id = loadout[slot.id];
    const m = id ? registry.get(id) : undefined;
    if (!m) continue;
    if (m.type === 'miningLaser') groups[slot.id] = 3;
    else if (m.type === 'laser' || m.type === 'railgun') groups[slot.id] = slot.kind === 'turret' ? 2 : 1;
  }
  return groups;
}

/** All design family ids, re-exported for UI option lists. */
export const GENERATOR_FAMILIES = DESIGN_FAMILY_IDS;
