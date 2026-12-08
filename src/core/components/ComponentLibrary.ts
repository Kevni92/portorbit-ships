import type { ComponentFamily, ComponentGeometry, ComponentParams } from '../model/component';
import { DESIGN_FAMILIES, type DesignFamilyId, isDesignFamilyId } from '../model/families';
import { SIZE_INFO, type SizeClass } from '../model/size';
import { boundsOf, emptyBounds, transformPolygon } from '../math/polygon';
import { type BuildContext, type ComponentBuilder, DEFAULT_BUILDERS } from './builders';

export interface ComponentInfo {
  family: ComponentFamily;
  label: string;
  group: 'Rumpf' | 'Antrieb' | 'Waffen' | 'Ausrüstung' | 'Fracht';
  /** Default preview parameters (in module units `u`) for catalogs. */
  preview?: (u: number) => ComponentParams;
}

export const COMPONENT_INFO: readonly ComponentInfo[] = [
  { family: 'cockpit', label: 'Cockpit / Bug', group: 'Rumpf', preview: (u) => ({ length: 6 * u, w: 1.7 * u }) },
  { family: 'bridge', label: 'Kommandobrücke', group: 'Rumpf', preview: (u) => ({ length: 4 * u, w: 1.6 * u }) },
  { family: 'hullSegment', label: 'Rumpfsegment', group: 'Rumpf', preview: (u) => ({ length: 7 * u, w0: 1.8 * u, w1: 2.2 * u, accent: true, variant: 3 }) },
  { family: 'connector', label: 'Verbindungselement', group: 'Rumpf', preview: (u) => ({ length: 3.5 * u, w: 0.9 * u }) },
  { family: 'armor', label: 'Panzerungssegment', group: 'Rumpf', preview: (u) => ({ length: 5 * u, thickness: 0.6 * u }) },
  { family: 'wing', label: 'Flügel / Ausleger', group: 'Rumpf', preview: (u) => ({ root: 4 * u, span: 3 * u, sweep: -1.6 * u, tip: 1.3 * u }) },
  { family: 'cargoContainer', label: 'Frachtcontainer', group: 'Fracht', preview: (u) => ({ length: 2.6 * u, width: 1.1 * u }) },
  { family: 'cargoBay', label: 'Frachtsektion', group: 'Fracht', preview: (u) => ({ length: 8 * u, w: 2.2 * u, cols: 3, rows: 1 }) },
  { family: 'engine', label: 'Triebwerk', group: 'Antrieb' },
  { family: 'thruster', label: 'Manövriertriebwerk', group: 'Antrieb' },
  { family: 'laser', label: 'Laserwaffe', group: 'Waffen' },
  { family: 'railgun', label: 'Railgun', group: 'Waffen' },
  { family: 'miningLaser', label: 'Bergbaulaser', group: 'Waffen' },
  { family: 'turret', label: 'Geschützturm', group: 'Waffen' },
  { family: 'sensor', label: 'Sensorschüssel', group: 'Ausrüstung' },
  { family: 'antenna', label: 'Antenne', group: 'Ausrüstung' },
  { family: 'hangar', label: 'Hangarmodul', group: 'Ausrüstung' },
  { family: 'mount', label: 'Waffenaufnahme / Modulanschluss', group: 'Ausrüstung' },
];

function paramsKey(params: ComponentParams | undefined): string {
  if (!params) return '';
  return Object.keys(params)
    .sort()
    .map((k) => {
      const v = params[k];
      return `${k}=${typeof v === 'number' ? Math.round(v * 1000) / 1000 : String(v)}`;
    })
    .join(',');
}

/**
 * Parametric component library. Builders are pure functions; results are cached by
 * family, size, design style and parameters so identical parts share geometry.
 */
export class ComponentLibrary {
  private readonly builders = new Map<string, ComponentBuilder>();
  private readonly cache = new Map<string, ComponentGeometry>();
  maxCacheEntries = 4000;

  constructor(builders: Readonly<Record<string, ComponentBuilder>> = DEFAULT_BUILDERS) {
    for (const [k, b] of Object.entries(builders)) this.builders.set(k, b);
  }

  register(family: string, builder: ComponentBuilder): this {
    this.builders.set(family, builder);
    this.clearCache();
    return this;
  }

  families(): string[] {
    return [...this.builders.keys()];
  }

  static key(family: string, size: SizeClass, params?: ComponentParams): string {
    return `${family}|${size}|${paramsKey(params)}`;
  }

  get(family: ComponentFamily | string, size: SizeClass, params?: ComponentParams): ComponentGeometry {
    const key = ComponentLibrary.key(family, size, params);
    const hit = this.cache.get(key);
    if (hit) return hit;
    const builder = this.builders.get(family);
    if (!builder) throw new Error(`Unknown component family "${family}"`);
    const styleParam = params?.['family'];
    const styleId: DesignFamilyId = isDesignFamilyId(styleParam) ? styleParam : 'aquila';
    const p = params ?? {};
    const ctx: BuildContext = {
      size,
      u: SIZE_INFO[size].unit,
      lvl: SIZE_INFO[size].index,
      params: p,
      style: DESIGN_FAMILIES[styleId].style,
      styleId,
      num: (n, f) => (typeof p[n] === 'number' ? (p[n] as number) : f),
      str: (n, f) => (typeof p[n] === 'string' ? (p[n] as string) : f),
      bool: (n, f) => (typeof p[n] === 'boolean' ? (p[n] as boolean) : f),
    };
    const built = builder(ctx);
    const bounds = emptyBounds();
    for (const s of built.shapes) boundsOf(s.poly, bounds);
    if (built.head) for (const s of built.head.shapes) boundsOf(transformPolygon(s.poly, built.head.pivot), bounds);
    const geometry: ComponentGeometry = Object.freeze({
      key,
      family: family as ComponentFamily,
      size,
      shapes: built.shapes,
      ...(built.head ? { head: built.head } : {}),
      anchors: built.anchors,
      bounds,
      ...(built.meta ? { meta: built.meta } : {}),
    });
    if (this.cache.size >= this.maxCacheEntries) this.cache.clear();
    this.cache.set(key, geometry);
    return geometry;
  }

  clearCache(): void {
    this.cache.clear();
  }

  get cacheSize(): number {
    return this.cache.size;
  }
}
