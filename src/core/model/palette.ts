/** Color roles referenced by component geometry. The palette resolves them to concrete colors. */
export type ColorRole =
  | 'hull'
  | 'secondary'
  | 'accent'
  | 'dark'
  | 'metal'
  | 'glass'
  | 'engine'
  | 'light'
  | 'cargoA'
  | 'cargoB'
  | 'cargoC';

export const COLOR_ROLES: readonly ColorRole[] = [
  'hull',
  'secondary',
  'accent',
  'dark',
  'metal',
  'glass',
  'engine',
  'light',
  'cargoA',
  'cargoB',
  'cargoC',
];

export interface Palette {
  id: string;
  name: string;
  /** Colors as 0xRRGGBB numbers. */
  colors: Record<ColorRole, number>;
}

function palette(id: string, name: string, c: Partial<Record<ColorRole, number>> & Pick<Record<ColorRole, number>, 'hull' | 'secondary' | 'accent'>): Palette {
  return {
    id,
    name,
    colors: {
      dark: 0x23272e,
      metal: 0x6b7280,
      glass: 0x4fb8e8,
      engine: 0x6cd2ff,
      light: 0xfff2b0,
      cargoA: 0xb5552f,
      cargoB: 0x3d6f8f,
      cargoC: 0x8a8f55,
      ...c,
    },
  };
}

export const PALETTES: readonly Palette[] = [
  palette('navy-white', 'Navy Weiß', { hull: 0xc9ced6, secondary: 0x56606e, accent: 0xc8323c, glass: 0x5fc4f0 }),
  palette('gunmetal', 'Gunmetal', { hull: 0x7d858f, secondary: 0x3b4149, accent: 0xf2b134, dark: 0x1c1f24 }),
  palette('olive-drab', 'Olive Drab', { hull: 0x7b8160, secondary: 0x4a4f3a, accent: 0xe0c341, metal: 0x77786a }),
  palette('sand-rust', 'Sand & Rost', { hull: 0xc2ab84, secondary: 0x7a5236, accent: 0xd5622a, glass: 0x7fd3c2 }),
  palette('teal-orange', 'Helion Teal', { hull: 0x5d8f93, secondary: 0x2e4a52, accent: 0xff8a2b, engine: 0xffb35c }),
  palette('hazard', 'Industrie Gelb', { hull: 0xd9a92a, secondary: 0x4a4744, accent: 0x1f1f1f, light: 0xffffff, engine: 0xffd27a }),
  palette('pirate', 'Schwarzmarkt', { hull: 0x3a3236, secondary: 0x1f1b1d, accent: 0xb3242f, glass: 0xff5a5a, engine: 0xff6a4d }),
  palette('ice', 'Polar', { hull: 0xe3eef2, secondary: 0x8aa5b2, accent: 0x2f7fd8, glass: 0x9fe6ff }),
  palette('copper', 'Kupfer', { hull: 0xa86d47, secondary: 0x4d3426, accent: 0x5fd0c0, metal: 0x8f8579 }),
  palette('violet', 'Konsortium Violett', { hull: 0x6e6684, secondary: 0x342f45, accent: 0x5ee0a0, engine: 0x9d8bff }),
];

export function getPalette(id: string): Palette | undefined {
  return PALETTES.find((p) => p.id === id);
}

/** Adjusts brightness: shade < 0 darkens towards black, shade > 0 lightens towards white. */
export function shadeColor(color: number, shade: number): number {
  if (shade === 0) return color;
  const r = (color >> 16) & 0xff;
  const g = (color >> 8) & 0xff;
  const b = color & 0xff;
  const f = (c: number): number =>
    Math.round(shade < 0 ? c * (1 + shade) : c + (255 - c) * shade);
  return (Math.max(0, Math.min(255, f(r))) << 16) | (Math.max(0, Math.min(255, f(g))) << 8) | Math.max(0, Math.min(255, f(b)));
}

export function mixColor(a: number, b: number, t: number): number {
  const ch = (shift: number): number => Math.round(((a >> shift) & 0xff) * (1 - t) + ((b >> shift) & 0xff) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

export function paletteKey(p: Palette): string {
  return COLOR_ROLES.map((r) => p.colors[r].toString(16)).join('.');
}
