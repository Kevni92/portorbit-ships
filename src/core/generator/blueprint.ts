import { ComponentLibrary } from '../components/ComponentLibrary';
import { engineDimensions } from '../components/builders';
import type { ComponentFamily, ComponentParams, ComponentPlacement } from '../model/component';
import { Z } from '../model/component';
import { DESIGN_FAMILIES, type DesignFamilyId } from '../model/families';
import type { SlotKind } from '../model/module';
import type { ShipRole } from '../model/roles';
import type { GeneratorProvenance, ModuleSlot, ShipDefinition } from '../model/ship';
import { SIZE_INFO, type SizeClass } from '../model/size';
import { boundsOf, emptyBounds, polygonArea, transformPolygon } from '../math/polygon';
import { hashString } from '../math/rng';

export type SectionKind = 'engine' | 'hull' | 'cargo' | 'neck' | 'truss' | 'nose';

/** One hull section; sections are listed from stern to bow and joined without gaps. */
export interface BlueprintSection {
  kind: SectionKind;
  length: number;
  /** Half width at the rear edge in meters. */
  w0: number;
  /** Half width at the front edge in meters. */
  w1: number;
  /** Hull surface style: plain | engine | armored | ribbed | deck. */
  style?: string;
  accent?: boolean;
  nose?: 'needle' | 'wedge' | 'blunt' | 'split';
  canopy?: boolean;
  cargo?: { rows: number; cols: number; fill?: number };
}

export interface BlueprintWing {
  /** Root trailing edge position (stern frame). */
  x: number;
  root: number;
  span: number;
  sweep: number;
  tip: number;
  hardpoint?: SizeClass | null;
}

export interface BlueprintPod {
  x: number;
  length: number;
  halfWidth: number;
  /** Lateral center offset (mirrored to both sides). */
  y: number;
  engines: number;
  engineSize: SizeClass;
  pylons?: number[];
  style?: string;
}

export interface BlueprintArmor {
  section: number;
  from: number;
  to: number;
  thickness: number;
}

export interface BlueprintBridge {
  x: number;
  y?: number;
  length: number;
  w: number;
  tiers?: number;
}

export interface BlueprintMount {
  kind: Exclude<SlotKind, 'internal' | 'engine'>;
  x: number;
  y: number;
  angle: number;
  size: SizeClass;
  /** Adds a symmetric partner at -y. */
  mirror?: boolean;
  arc?: number;
  label?: string;
}

/**
 * Hull blueprint in the stern frame (x = 0 at the stern, growing towards the bow).
 * Both the procedural generator and hand-made templates produce blueprints, so
 * every ship passes the same geometric rule system.
 */
export interface HullBlueprint {
  name: string;
  sizeClass: SizeClass;
  role: ShipRole;
  family: DesignFamilyId;
  variant?: number;
  /** Overrides the family chamfer (0..0.6). */
  chamfer?: number;
  sections: BlueprintSection[];
  engines?: { count: number; size: SizeClass };
  wings?: BlueprintWing[];
  pods?: BlueprintPod[];
  armor?: BlueprintArmor[];
  bridges?: BlueprintBridge[];
  mounts?: BlueprintMount[];
  thrusters?: { size?: SizeClass; stations?: number[] } | false;
  internal: SizeClass[];
  tags?: string[];
}

export interface LaidSection extends BlueprintSection {
  index: number;
  x0: number;
  x1: number;
  c0: number;
  c1: number;
}

/** Section layout with width queries used by generator and builder. */
export class HullLayout {
  readonly sections: LaidSection[];
  readonly length: number;

  constructor(sections: BlueprintSection[], chamfer: number) {
    let x = 0;
    const laid: LaidSection[] = sections.map((s, index) => {
      const r: LaidSection = { ...s, index, x0: x, x1: x + s.length, c0: 0, c1: 0 };
      x += s.length;
      return r;
    });
    const eps = 1e-6;
    for (let i = 0; i < laid.length; i++) {
      const s = laid[i] as LaidSection;
      const prev = laid[i - 1];
      const next = laid[i + 1];
      const lim = s.length * 0.4;
      // Join rule: only the wider side of a join may be chamfered, and never by more
      // than the width step. This guarantees gap free, notch free section joins.
      if (!prev) s.c0 = Math.min(s.w0 * chamfer * (s.kind === 'engine' ? 0.7 : 0.9), lim);
      else if (s.w0 > prev.w1 + eps) s.c0 = Math.min(s.w0 - prev.w1, s.w0 * chamfer * 1.1, lim);
      if (!next) s.c1 = Math.min(s.w1 * chamfer, lim);
      else if (s.w1 > next.w0 + eps) s.c1 = Math.min(s.w1 - next.w0, s.w1 * chamfer * 1.2, lim);
    }
    this.sections = laid;
    this.length = x;
  }

  sectionAt(x: number): LaidSection | undefined {
    return this.sections.find((s) => x >= s.x0 - 1e-9 && x <= s.x1 + 1e-9);
  }

  /** Conservative half width of the solid hull at x (accounts for chamfers and nose taper). */
  halfWidthAt(x: number): number {
    const s = this.sectionAt(x);
    if (!s) return 0;
    const t = s.length > 0 ? (x - s.x0) / s.length : 0;
    const lin = s.w0 + (s.w1 - s.w0) * t;
    switch (s.kind) {
      case 'nose': {
        const taper = s.nose === 'needle' ? 0.95 : s.nose === 'wedge' ? 0.85 : s.nose === 'split' ? 0.35 : 0.6;
        return s.w0 * (1 - taper * Math.pow(t, 1.2));
      }
      case 'neck':
        return Math.min(s.w0, s.w1);
      case 'truss':
        return Math.min(s.w0, s.w1) * 0.25;
      case 'cargo':
        return Math.max(s.w0, s.w1);
      default:
        return Math.max(0, Math.min(lin, s.w0 - s.c0 + (x - s.x0), s.w1 - s.c1 + (s.x1 - x)));
    }
  }

  minHalfWidth(x0: number, x1: number, samples = 9): number {
    let m = Infinity;
    for (let i = 0; i < samples; i++) m = Math.min(m, this.halfWidthAt(x0 + ((x1 - x0) * i) / (samples - 1)));
    return m;
  }
}

const SECTION_COMPONENT: Record<SectionKind, ComponentFamily> = {
  engine: 'hullSegment',
  hull: 'hullSegment',
  cargo: 'cargoBay',
  neck: 'connector',
  truss: 'connector',
  nose: 'cockpit',
};

/** Rotation offset between a slot facing and the component's native facing. */
export function slotComponentRotation(kind: SlotKind, angle: number): number {
  return kind === 'engine' ? angle - Math.PI : angle;
}

export interface BuildDefinitionOptions {
  id?: string;
  generator?: GeneratorProvenance;
}

/** Converts a blueprint into a complete, renderer independent ship definition. */
export function buildShipDefinition(bp: HullBlueprint, library: ComponentLibrary, opts: BuildDefinitionOptions = {}): ShipDefinition {
  const style = DESIGN_FAMILIES[bp.family].style;
  const layout = new HullLayout(bp.sections, bp.chamfer ?? style.chamfer);
  const placements: ComponentPlacement[] = [];
  const structural: ComponentPlacement[] = [];
  const slots: ModuleSlot[] = [];
  const fam = { family: bp.family };
  const variant = bp.variant ?? 0;
  let cargoVolume = 0;
  const counters: Record<string, number> = {};
  const nextId = (prefix: string): string => {
    counters[prefix] = (counters[prefix] ?? 0) + 1;
    return `${prefix}${counters[prefix]}`;
  };
  const addStructural = (p: ComponentPlacement): void => {
    placements.push(p);
    structural.push(p);
  };

  // 1. Hull sections.
  for (const s of layout.sections) {
    const family = SECTION_COMPONENT[s.kind];
    let params: ComponentParams;
    switch (s.kind) {
      case 'nose':
        params = { ...fam, length: s.length, w: s.w0, nose: s.nose ?? style.nose, canopy: s.canopy ?? SIZE_INFO[bp.sizeClass].index <= 1 };
        break;
      case 'cargo':
        params = { ...fam, length: s.length, w: Math.max(s.w0, s.w1), rows: s.cargo?.rows ?? 1, cols: s.cargo?.cols ?? 3, fill: s.cargo?.fill ?? 1, variant: variant * 31 + s.index };
        break;
      case 'neck':
      case 'truss':
        params = { ...fam, length: s.length, w: Math.min(s.w0, s.w1), style: s.kind === 'truss' ? 'truss' : 'neck' };
        break;
      default:
        params = {
          ...fam,
          length: s.length,
          w0: s.w0,
          w1: s.w1,
          c0: s.c0,
          c1: s.c1,
          style: s.style ?? (s.kind === 'engine' ? 'engine' : 'plain'),
          accent: s.accent ?? false,
          variant: variant * 31 + s.index,
        };
    }
    const p: ComponentPlacement = { family, size: bp.sizeClass, params, x: s.x0, y: 0, rotation: 0, z: Z.hull };
    addStructural(p);
    if (s.kind === 'cargo') {
      const meta = library.get(family, bp.sizeClass, params).meta;
      cargoVolume += (meta?.['containers'] ?? 0) * (meta?.['containerVolume'] ?? 0);
    }
  }

  // 2. Main engines on the stern edge.
  if (bp.engines && bp.engines.count > 0) {
    const eSize = bp.engines.size;
    const dim = engineDimensions(SIZE_INFO[eSize].unit, SIZE_INFO[eSize].index);
    const gap = dim.halfWidth * 0.12;
    const total = bp.engines.count * dim.halfWidth * 2 + (bp.engines.count - 1) * gap;
    const ox = -dim.housingRear * 0.35;
    for (let i = 0; i < bp.engines.count; i++) {
      const y = -total / 2 + dim.halfWidth + i * (dim.halfWidth * 2 + gap);
      slots.push({ id: nextId('engine'), kind: 'engine', size: eSize, external: true, x: ox, y, angle: Math.PI });
    }
    linkMirrors(slots.filter((s) => s.kind === 'engine'));
  }

  // 3. Side pods with pylons and engines.
  for (const pod of bp.pods ?? []) {
    for (const sgn of [-1, 1]) {
      const params = { ...fam, length: pod.length, w0: pod.halfWidth, w1: pod.halfWidth, c0: pod.halfWidth * 0.3, c1: pod.halfWidth * 0.75, style: pod.style ?? 'armored', variant: variant + 7 };
      addStructural({ family: 'hullSegment', size: bp.sizeClass, params, x: pod.x, y: sgn * pod.y, rotation: 0, z: Z.pods });
      const pylonW = Math.min(pod.length * 0.09, pod.halfWidth * 0.55);
      for (const px of pod.pylons ?? [pod.x + pod.length * 0.3, pod.x + pod.length * 0.7]) {
        const hw = layout.halfWidthAt(px);
        const ov = Math.min(hw * 0.3, pylonW);
        const len = pod.y - hw + ov;
        if (len <= pod.halfWidth * 0.5) continue;
        addStructural({
          family: 'connector',
          size: bp.sizeClass,
          params: { ...fam, length: len, w: pylonW, style: 'neck' },
          x: px,
          y: sgn * (hw - ov),
          rotation: (sgn * Math.PI) / 2,
          z: Z.pylons,
        });
      }
      const dim = engineDimensions(SIZE_INFO[pod.engineSize].unit, SIZE_INFO[pod.engineSize].index);
      const gap = dim.halfWidth * 0.12;
      const total = pod.engines * dim.halfWidth * 2 + (pod.engines - 1) * gap;
      for (let i = 0; i < pod.engines; i++) {
        const y = sgn * pod.y - total / 2 + dim.halfWidth + i * (dim.halfWidth * 2 + gap);
        slots.push({ id: nextId('engine'), kind: 'engine', size: pod.engineSize, external: true, x: pod.x - dim.housingRear * 0.35, y, angle: Math.PI });
      }
    }
  }

  // 4. Wings (root edge buried in the hull by a fixed overlap).
  for (const w of bp.wings ?? []) {
    const minHw = layout.minHalfWidth(w.x, w.x + w.root);
    const ov = Math.min(w.root * 0.15, minHw * 0.35);
    const y0 = minHw - ov;
    const params = { ...fam, root: w.root, span: w.span + ov, sweep: w.sweep, tip: w.tip, hardpoint: !!w.hardpoint };
    const geo = library.get('wing', bp.sizeClass, params);
    addStructural({ family: 'wing', size: bp.sizeClass, params, x: w.x, y: -y0, rotation: 0, z: Z.wings });
    addStructural({ family: 'wing', size: bp.sizeClass, params, x: w.x, y: y0, rotation: 0, mirrorY: true, z: Z.wings });
    const tip = geo.anchors.find((a) => a.id === 'tip');
    if (tip && w.hardpoint) {
      const a: ModuleSlot = { id: nextId('weapon'), kind: 'weapon', size: w.hardpoint, external: true, x: w.x + tip.x, y: -y0 + tip.y, angle: 0, arc: 0.12, label: 'Flügelspitze' };
      const b: ModuleSlot = { ...a, id: nextId('weapon'), y: -a.y, mirrorOf: a.id };
      a.mirrorOf = b.id;
      slots.push(a, b);
    }
  }

  // 5. Armor plates along the hull edges.
  for (const a of bp.armor ?? []) {
    const s = layout.sections[a.section];
    if (!s || s.kind === 'nose' || s.kind === 'truss') continue;
    // Plates follow straight edges only; chamfered corners are left free.
    const from = Math.max(a.from, s.c0 / s.length + 0.02);
    const to = Math.min(a.to, 1 - s.c1 / s.length - 0.02);
    if (to - from < 0.12) continue;
    const x0 = s.x0 + s.length * from;
    const x1 = s.x0 + s.length * to;
    const w0 = layout.halfWidthAt(x0);
    const w1 = layout.halfWidthAt(x1);
    const ang = Math.atan2(-(w1 - w0), x1 - x0);
    const len = Math.hypot(x1 - x0, w1 - w0);
    const inset = a.thickness * 0.3;
    const params = { ...fam, length: len, thickness: a.thickness };
    addStructural({ family: 'armor', size: bp.sizeClass, params, x: x0, y: -(w0 - inset), rotation: ang, z: Z.armor });
    addStructural({ family: 'armor', size: bp.sizeClass, params, x: x0, y: w0 - inset, rotation: -ang, mirrorY: true, z: Z.armor });
  }

  // 6. Superstructure.
  for (const b of bp.bridges ?? []) {
    placements.push({ family: 'bridge', size: bp.sizeClass, params: { ...fam, length: b.length, w: b.w, ...(b.tiers ? { tiers: b.tiers } : {}) }, x: b.x, y: b.y ?? 0, rotation: 0, z: Z.superstructure });
  }

  // 7. External mounts.
  for (const m of bp.mounts ?? []) {
    const a: ModuleSlot = { id: nextId(m.kind), kind: m.kind, size: m.size, external: true, x: m.x, y: m.y, angle: m.angle, ...(m.arc !== undefined ? { arc: m.arc } : {}), ...(m.label ? { label: m.label } : {}) };
    slots.push(a);
    if (m.mirror && Math.abs(m.y) > 1e-6) {
      const b: ModuleSlot = { ...a, id: nextId(m.kind), y: -m.y, angle: -m.angle, mirrorOf: a.id };
      a.mirrorOf = b.id;
      slots.push(b);
    }
  }

  // 8. Maneuvering thrusters at the hull edges.
  if (bp.thrusters !== false) {
    const tSize = bp.thrusters?.size ?? bp.sizeClass;
    const lvl = SIZE_INFO[bp.sizeClass].index;
    const stations = bp.thrusters?.stations ?? (lvl <= 1 ? [0.1, 0.8] : lvl === 2 ? [0.1, 0.5, 0.84] : [0.08, 0.36, 0.62, 0.86]);
    const tu = SIZE_INFO[tSize].unit;
    for (const f of stations) {
      const x = layout.length * f;
      const hw = layout.halfWidthAt(x);
      if (hw <= tu * 0.4) continue;
      const out = f < 0.3 ? Math.PI / 2 + 0.45 : f > 0.7 ? Math.PI / 2 - 0.45 : Math.PI / 2;
      const a: ModuleSlot = { id: nextId('thruster'), kind: 'thruster', size: tSize, external: true, x, y: -(hw - tu * 0.12), angle: -out };
      const b: ModuleSlot = { ...a, id: nextId('thruster'), y: -a.y, angle: out, mirrorOf: a.id };
      a.mirrorOf = b.id;
      slots.push(a, b);
    }
  }

  // 9. Internal equipment slots.
  bp.internal.forEach((size) => slots.push({ id: nextId('internal'), kind: 'internal', size, external: false, x: 0, y: 0, angle: 0 }));

  // Center the ship on its bounding box.
  const bounds = emptyBounds();
  const outline: number[][] = [];
  for (const p of placements) {
    const g = library.get(p.family, p.size, p.params);
    for (const s of g.shapes) boundsOf(transformPolygon(s.poly, p), bounds);
  }
  for (const slot of slots.filter((s) => s.kind === 'engine')) {
    const g = library.get('engine', slot.size, fam);
    for (const s of g.shapes) boundsOf(transformPolygon(s.poly, { x: slot.x, y: slot.y }), bounds);
  }
  const dx = -(bounds.minX + bounds.maxX) / 2;
  for (const p of placements) p.x += dx;
  for (const s of slots) if (s.external) s.x += dx;
  bounds.minX += dx;
  bounds.maxX += dx;
  let area = 0;
  for (const p of structural) {
    const g = library.get(p.family, p.size, p.params);
    const first = g.shapes[0];
    if (!first) continue;
    const poly = transformPolygon(first.poly, p);
    outline.push(poly);
    area += polygonArea(poly);
  }

  const length = bounds.maxX - bounds.minX;
  const width = bounds.maxY - bounds.minY;
  const lvl = SIZE_INFO[bp.sizeClass].index;
  const u = SIZE_INFO[bp.sizeClass].unit;
  const definition: ShipDefinition = {
    id: opts.id ?? `ship-${hashString(JSON.stringify([bp.name, bp.sizeClass, bp.role, bp.family, bp.sections, variant]))}`,
    name: bp.name,
    manufacturer: bp.family,
    sizeClass: bp.sizeClass,
    role: bp.role,
    dimensions: { length: round(length, 1), width: round(width, 1) },
    base: {
      mass: round(area * 0.06 * Math.sqrt(length), 1),
      hull: Math.round(2.5 * Math.pow(area, 0.85)),
      cargo: Math.round(cargoVolume),
      energyCapacity: Math.round(30 * Math.pow(4, lvl)),
      fuelCapacity: Math.round(40 * Math.pow(4, lvl)),
      sensorRange: Math.round(1500 * (1 + lvl * 0.6)),
      armorRating: style.armorBands ? 0.06 : 0.03,
    },
    slots,
    visual: {
      hull: placements.sort((a, b) => a.z - b.z),
      outline,
      shield: {
        cx: 0,
        cy: 0,
        rx: length / 2 + u * 1.2,
        ry: Math.max(width / 2 + u * 1.2, length * 0.2),
      },
      bounds: { minX: bounds.minX, minY: bounds.minY, maxX: bounds.maxX, maxY: bounds.maxY },
    },
    ...(opts.generator ? { generator: opts.generator } : {}),
    ...(bp.tags ? { tags: bp.tags } : {}),
  };
  return definition;
}

function linkMirrors(list: ModuleSlot[]): void {
  for (const a of list) {
    if (a.y >= -1e-6) continue;
    const b = list.find((s) => s !== a && Math.abs(s.x - a.x) < 1e-6 && Math.abs(s.y + a.y) < 1e-6);
    if (b) {
      a.mirrorOf = b.id;
      b.mirrorOf = a.id;
    }
  }
}

const round = (v: number, d: number): number => Math.round(v * 10 ** d) / 10 ** d;
