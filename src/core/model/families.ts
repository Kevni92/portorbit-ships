/**
 * A design family represents a ship manufacturer with a consistent shape language.
 * Every parametric component reads the style to adapt chamfers, nozzle shapes and
 * detailing, so that all parts of one manufacturer look related.
 */
export interface DesignFamily {
  id: DesignFamilyId;
  name: string;
  description: string;
  defaultPalettes: readonly string[];
  style: FamilyStyle;
}

export type DesignFamilyId = 'aquila' | 'vanguard' | 'helion' | 'meridian';

export interface FamilyStyle {
  /** Corner cut relative to the local half width (0..0.6). */
  chamfer: number;
  nose: 'needle' | 'wedge' | 'blunt' | 'split';
  wing: 'swept' | 'delta' | 'straight' | 'forward';
  /** Width multiplier applied to all hull sections. */
  widthFactor: number;
  /** Rim width relative to the local half width; larger values read as thicker plating. */
  bevel: number;
  nozzle: 'round' | 'square' | 'slot';
  armorBands: boolean;
  /** 0..1, amount of small surface details. */
  detail: number;
  accent: 'stripe' | 'tips' | 'band' | 'chevron';
}

export const DESIGN_FAMILIES: Readonly<Record<DesignFamilyId, DesignFamily>> = {
  aquila: {
    id: 'aquila',
    name: 'Aquila Dynamics',
    description: 'Militärische Präzisionswerft: schlanke Rümpfe, tiefe Fasen, gepfeilte Flügel.',
    defaultPalettes: ['navy-white', 'ice', 'gunmetal'],
    style: { chamfer: 0.42, nose: 'needle', wing: 'swept', widthFactor: 0.92, bevel: 0.16, nozzle: 'round', armorBands: false, detail: 0.55, accent: 'chevron' },
  },
  vanguard: {
    id: 'vanguard',
    name: 'Vanguard Heavy Yards',
    description: 'Schwerindustrie: blockige Panzerung, stumpfe Buge, robuste Geradflügel.',
    defaultPalettes: ['olive-drab', 'gunmetal', 'pirate'],
    style: { chamfer: 0.16, nose: 'blunt', wing: 'straight', widthFactor: 1.12, bevel: 0.2, nozzle: 'square', armorBands: true, detail: 0.75, accent: 'band' },
  },
  helion: {
    id: 'helion',
    name: 'Helion Konsortium',
    description: 'Keilförmige Hightech-Rümpfe mit Deltaflügeln und Schlitzdüsen.',
    defaultPalettes: ['teal-orange', 'violet', 'copper'],
    style: { chamfer: 0.55, nose: 'wedge', wing: 'delta', widthFactor: 1.0, bevel: 0.14, nozzle: 'slot', armorBands: false, detail: 0.45, accent: 'stripe' },
  },
  meridian: {
    id: 'meridian',
    name: 'Meridian Logistik',
    description: 'Zivile Nutzfahrzeuge: modulare Rahmen, gespaltene Buge, viel sichtbare Technik.',
    defaultPalettes: ['hazard', 'sand-rust', 'copper'],
    style: { chamfer: 0.25, nose: 'split', wing: 'forward', widthFactor: 1.05, bevel: 0.18, nozzle: 'square', armorBands: false, detail: 0.9, accent: 'tips' },
  },
};

export const DESIGN_FAMILY_IDS = Object.keys(DESIGN_FAMILIES) as DesignFamilyId[];

export function isDesignFamilyId(v: unknown): v is DesignFamilyId {
  return typeof v === 'string' && v in DESIGN_FAMILIES;
}
