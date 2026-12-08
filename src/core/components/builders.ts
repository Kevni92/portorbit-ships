import type { ComponentAnchor, ComponentParams, ShapeDef } from '../model/component';
import type { DesignFamilyId, FamilyStyle } from '../model/families';
import type { ColorRole } from '../model/palette';
import type { SizeClass } from '../model/size';
import { chamferRect, mirrorHalf, type Polygon, rect, regularPolygon, transformPolygon } from '../math/polygon';
import { Rng } from '../math/rng';
import { clipHalfPlane, insetPolygon, lineQuad, plate, pushTransformed, widthAt } from './shapes';

export interface BuildContext {
  readonly size: SizeClass;
  /** Module base unit of the size class in meters. */
  readonly u: number;
  /** Detail level 0..3 (= size index); larger components get more construction detail. */
  readonly lvl: number;
  readonly params: ComponentParams;
  readonly style: FamilyStyle;
  readonly styleId: DesignFamilyId;
  num(name: string, fallback: number): number;
  str(name: string, fallback: string): string;
  bool(name: string, fallback: boolean): boolean;
}

export interface BuildResult {
  shapes: ShapeDef[];
  head?: { pivot: { x: number; y: number }; shapes: ShapeDef[] };
  anchors: ComponentAnchor[];
  meta?: Record<string, number>;
}

export type ComponentBuilder = (ctx: BuildContext) => BuildResult;

const RED = 0xff3b30;
const AMBER = 0xffb000;
const COIL = 0x7fdcff;

function clean(poly: Polygon): Polygon {
  const out: Polygon = [];
  for (let i = 0; i < poly.length; i += 2) {
    const x = poly[i] as number;
    const y = poly[i + 1] as number;
    const n = out.length;
    if (n >= 2 && Math.abs((out[n - 2] as number) - x) < 1e-9 && Math.abs((out[n - 1] as number) - y) < 1e-9) continue;
    out.push(x, y);
  }
  if (out.length >= 4 && Math.abs((out[0] as number) - (out[out.length - 2] as number)) < 1e-9 && Math.abs((out[1] as number) - (out[out.length - 1] as number)) < 1e-9) {
    out.length -= 2;
  }
  return out;
}

function symmetricPairs(rng: Rng, count: number, fn: (x: number, yFrac: number, i: number) => void): void {
  for (let i = 0; i < count; i++) fn(rng.next(), rng.range(0.25, 0.8), i);
}

function paintRegion(out: ShapeDef[], poly: Polygon | null, color: ColorRole, shade = 0, alpha?: number): void {
  if (!poly || poly.length < 6) return;
  out.push(alpha === undefined ? { poly, color, shade } : { poly, color, shade, alpha });
}

// ---------------------------------------------------------------------------
// Hull segment
// ---------------------------------------------------------------------------

export const hullSegment: ComponentBuilder = (c) => {
  const L = c.num('length', 8 * c.u);
  const w0 = c.num('w0', 2 * c.u);
  const w1 = c.num('w1', 2 * c.u);
  const c0 = Math.min(c.num('c0', 0), w0 * 0.7, L * 0.45);
  const c1 = Math.min(c.num('c1', 0), w1 * 0.7, L * 0.45);
  const style = c.str('style', 'plain');
  const rng = new Rng(`hull:${c.num('variant', 0)}:${c.styleId}`);
  const minW = Math.min(w0, w1);
  const b = minW * c.style.bevel * (c.lvl >= 2 ? 0.8 : 1);
  const out: ShapeDef[] = [];
  const poly = clean(mirrorHalf([[0, -(w0 - c0)], [c0, -w0], [L - c1, -w1], [L, -(w1 - c1)]]));
  plate(out, poly, { bevel: b, light: 'port' });
  const deckW = (x: number): number => widthAt(x, 0, w0, L, w1) - b;
  const lineW = Math.max(c.u * 0.06, minW * 0.018);

  if (style === 'deck') {
    const rw = minW * 0.34;
    out.push({ poly: rect(b * 1.5, -rw, L - b * 3, rw * 2), color: 'dark', shade: 0.12 });
    const dash = Math.max(c.u * 1.2, L / 18);
    for (let x = b * 2; x + dash * 0.6 < L - b * 2; x += dash) {
      out.push({ poly: rect(x, -lineW, dash * 0.55, lineW * 2), color: 'light', shade: 0, alpha: 0.75 });
    }
    for (let x = b * 2; x < L - b * 2; x += dash * 0.5) {
      out.push({ poly: rect(x, -rw + lineW, lineW * 2, lineW * 2), color: 'light', glow: true, alpha: 0.9 });
      out.push({ poly: rect(x, rw - lineW * 3, lineW * 2, lineW * 2), color: 'light', glow: true, alpha: 0.9 });
    }
  } else {
    const sw = minW * (style === 'engine' ? 0.2 : 0.13);
    out.push({ poly: chamferRect(b * 1.4, -sw, L - b * 1.4, sw, Math.min(sw * 0.6, L * 0.1)), color: 'hull', shade: 0.17 });
  }

  // Transverse panel seams.
  const seams = 1 + c.lvl + Math.round(c.style.detail * 2);
  for (let i = 0; i < seams; i++) {
    const x = (L * (i + 1)) / (seams + 1) + rng.range(-0.25, 0.25) * (L / (seams + 1));
    const w = deckW(x);
    if (w <= lineW * 3) continue;
    out.push({ poly: rect(x - lineW / 2, -w, lineW, w * 2), color: 'dark', shade: 0, alpha: 0.5 });
  }

  if (style === 'engine') {
    const slats = 3 + c.lvl;
    const vx0 = b * 1.5;
    const vstep = Math.min(L * 0.5, minW * 1.2) / slats;
    for (let i = 0; i < slats; i++) {
      const x = vx0 + i * vstep;
      const w = deckW(x);
      for (const sgn of [-1, 1]) {
        out.push({ poly: rect(x, sgn < 0 ? -w * 0.85 : w * 0.45, vstep * 0.5, w * 0.4), color: 'dark', shade: 0.05 });
      }
    }
  }

  if (style === 'armored' || (c.style.armorBands && style === 'plain')) {
    const bw = minW * 0.16;
    const segs = Math.max(2, Math.round(L / (minW * 0.9)));
    const segL = (L - b * 2) / segs;
    for (let i = 0; i < segs; i++) {
      const x0 = b + i * segL + lineW;
      const x1 = x0 + segL - lineW * 2;
      for (const sgn of [-1, 1]) {
        const wa = deckW(x0);
        const wb = deckW(x1);
        const band: Polygon = sgn < 0
          ? [x0, -wa, x1, -wb, x1, -wb + bw, x0, -wa + bw]
          : [x0, wa - bw, x1, wb - bw, x1, wb, x0, wa];
        out.push({ poly: band, color: 'secondary', shade: sgn < 0 ? 0.12 : 0 });
      }
    }
  }

  if (style === 'ribbed') {
    const ribs = Math.max(3, Math.round(L / (minW * 0.55)));
    for (let i = 1; i < ribs; i++) {
      const x = (L * i) / ribs;
      const w = deckW(x);
      out.push({ poly: rect(x - lineW, -w, lineW * 2, w * 2), color: 'secondary', shade: 0.05 });
    }
  }

  if (style !== 'deck') {
    const greebles = Math.round((2 + c.lvl * 2.5) * c.style.detail);
    symmetricPairs(rng, greebles, (fx, fy) => {
      const x = L * (0.12 + fx * 0.76);
      const w = deckW(x);
      const gw = minW * rng.range(0.1, 0.22);
      const gl = Math.min(L * 0.12, minW * rng.range(0.15, 0.35));
      const y = -(w * fy);
      if (Math.abs(y) - gw / 2 < minW * 0.16) return;
      const tone = rng.pick<[ColorRole, number]>([['metal', -0.05], ['dark', 0.18], ['secondary', 0.08]]);
      out.push({ poly: rect(x - gl / 2, y - gw / 2, gl, gw), color: tone[0], shade: tone[1] });
      out.push({ poly: rect(x - gl / 2, -y - gw / 2, gl, gw), color: tone[0], shade: tone[1] - 0.08 });
    });
  }

  if (c.bool('accent', false)) {
    const ax = L * 0.78;
    const aw = Math.max(L * 0.045, lineW * 3);
    if (c.style.accent === 'band') {
      const w = deckW(ax);
      out.push({ poly: rect(ax, -w, aw, w * 2), color: 'accent' });
    } else if (c.style.accent === 'stripe') {
      for (const sgn of [-1, 1]) {
        out.push({ poly: lineQuad(L * 0.15, sgn * deckW(L * 0.15) * 0.62, L * 0.92, sgn * deckW(L * 0.92) * 0.62, aw * 0.6), color: 'accent' });
      }
    } else if (c.style.accent === 'chevron') {
      const w = deckW(ax) * 0.8;
      for (const sgn of [-1, 1]) out.push({ poly: lineQuad(ax - w * 0.6, sgn * w, ax, 0, aw * 0.9), color: 'accent' });
    }
  }

  return {
    shapes: out,
    anchors: [
      { id: 'rear', kind: 'rear', x: 0, y: 0, angle: Math.PI, halfWidth: w0 },
      { id: 'front', kind: 'front', x: L, y: 0, angle: 0, halfWidth: w1 },
    ],
  };
};

// ---------------------------------------------------------------------------
// Cockpit / nose
// ---------------------------------------------------------------------------

export function noseOutline(nose: string, L: number, w: number): Polygon {
  switch (nose) {
    case 'needle':
      return mirrorHalf([[0, -w], [L * 0.4, -w * 0.92], [L * 0.82, -w * 0.38], [L, -w * 0.08]]);
    case 'wedge':
      return mirrorHalf([[0, -w], [L * 0.22, -w], [L, -w * 0.2]]);
    case 'split':
      return mirrorHalf([[0, -w], [L * 0.8, -w * 0.9], [L, -w * 0.66], [L, -w * 0.34], [L * 0.74, -w * 0.16], [L * 0.74, 0]]);
    case 'blunt':
    default:
      return mirrorHalf([[0, -w], [L * 0.62, -w * 0.95], [L * 0.9, -w * 0.72], [L, -w * 0.4]]);
  }
}

export const cockpit: ComponentBuilder = (c) => {
  const L = c.num('length', 6 * c.u);
  const w = c.num('w', 1.6 * c.u);
  const nose = c.str('nose', c.style.nose);
  const canopy = c.bool('canopy', c.lvl <= 1);
  const out: ShapeDef[] = [];
  const poly = noseOutline(nose, L, w);
  const b = w * c.style.bevel * (c.lvl >= 2 ? 0.8 : 1);
  const deck = plate(out, poly, { bevel: b, light: 'port' });
  out.push({ poly: chamferRect(b * 1.4, -w * 0.12, L * (nose === 'split' ? 0.6 : 0.72), w * 0.12, w * 0.06), color: 'hull', shade: 0.17 });

  if (c.style.accent === 'tips' || c.style.accent === 'chevron') {
    paintRegion(out, clipHalfPlane(deck, -1, 0, -L * 0.86), 'accent');
  }
  if (c.style.accent === 'band' || c.style.accent === 'stripe') {
    paintRegion(out, clipHalfPlane(clipHalfPlane(deck, -1, 0, -L * 0.18), 1, 0, L * 0.24), 'accent');
  }

  if (canopy) {
    const cx = L * (nose === 'split' ? 0.4 : nose === 'needle' ? 0.52 : 0.48);
    const cl = L * 0.34;
    const hw = w * (nose === 'needle' ? 0.4 : 0.46);
    const glass = mirrorHalf([[cx - cl / 2, -hw * 0.6], [cx - cl * 0.15, -hw], [cx + cl * 0.22, -hw * 0.85], [cx + cl / 2, -hw * 0.3]]);
    out.push({ poly: transformPolygon(glass, { x: -cx * 0.08, y: 0, scale: 1.08 }), color: 'dark', shade: 0 });
    out.push({ poly: glass, color: 'glass', shade: -0.1 });
    const lit = clipHalfPlane(glass, 0, 1, -hw * 0.35);
    paintRegion(out, lit, 'glass', 0.35);
    out.push({ poly: lineQuad(cx - cl * 0.12, -hw * 0.95, cx - cl * 0.12, hw * 0.95, Math.max(c.u * 0.08, cl * 0.04)), color: 'dark', shade: 0.1 });
  } else {
    // Command ships use a band of bridge windows instead of a fighter canopy.
    const wx = L * (nose === 'split' ? 0.5 : 0.58);
    const span = (widthAtPoly(poly, wx) - b) * 0.8;
    const n = 3 + c.lvl * 2;
    const ww = (span * 2) / (n * 1.6);
    for (let i = 0; i < n; i++) {
      const y = -span + ww * 0.3 + i * ww * 1.6;
      out.push({ poly: rect(wx, y, L * 0.05, ww), color: 'glass', shade: 0.1, glow: true, alpha: 0.95 });
    }
    out.push({ poly: rect(wx - L * 0.02, -span - ww * 0.3, L * 0.012, span * 2 + ww * 0.6), color: 'dark', shade: 0 });
    if (nose !== 'split') {
      out.push({ poly: regularPolygon(L * 0.86, 0, w * 0.12, 4), color: 'dark', shade: 0.05 });
    }
  }

  return { shapes: out, anchors: [{ id: 'rear', kind: 'rear', x: 0, y: 0, angle: Math.PI, halfWidth: w }] };
};

function widthAtPoly(poly: Polygon, x: number): number {
  let best = 0;
  const n = poly.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const x0 = poly[i * 2] as number;
    const y0 = poly[i * 2 + 1] as number;
    const x1 = poly[j * 2] as number;
    const y1 = poly[j * 2 + 1] as number;
    if ((x0 - x) * (x1 - x) <= 0 && x0 !== x1) {
      const y = y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
      best = Math.max(best, Math.abs(y));
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Bridge superstructure
// ---------------------------------------------------------------------------

export const bridge: ComponentBuilder = (c) => {
  const L = c.num('length', 4 * c.u);
  const w = c.num('w', 1.6 * c.u);
  const tiers = Math.round(c.num('tiers', 1 + (c.lvl >= 2 ? 1 : 0) + (c.lvl >= 3 ? 1 : 0)));
  const out: ShapeDef[] = [];
  let top = { x0: 0, x1: 0, w: 0 };
  for (let k = 0; k < tiers; k++) {
    const lk = L * (1 - 0.24 * k);
    const wk = w * (1 - 0.24 * k);
    const cx = -L * 0.07 * k;
    const x0 = cx - lk / 2;
    const x1 = cx + lk / 2;
    const ch = Math.min(wk * (0.2 + c.style.chamfer * 0.6), lk * 0.3);
    plate(out, chamferRect(x0, -wk, x1, wk, [ch * 0.5, ch, ch, ch * 0.5]), {
      bevel: wk * 0.14,
      shade: 0.04 + 0.07 * k,
      light: 'port',
      rimShade: -0.5,
    });
    top = { x0, x1, w: wk };
  }
  const ww = Math.max(c.u * 0.12, (top.x1 - top.x0) * 0.07);
  out.push({ poly: rect(top.x1 - ww * 3, -top.w * 0.72, ww, top.w * 1.44), color: 'glass', shade: 0.15, glow: true });
  out.push({ poly: lineQuad(top.x0 + (top.x1 - top.x0) * 0.25, 0, top.x0 - (top.x1 - top.x0) * 0.1, -top.w * 0.4, ww * 0.6), color: 'metal', shade: 0.25 });
  out.push({ poly: regularPolygon(top.x0 - (top.x1 - top.x0) * 0.1, -top.w * 0.4, ww * 0.9, 6), color: 'light', glow: true });
  if (c.style.accent !== 'tips') {
    out.push({ poly: rect(top.x0 + (top.x1 - top.x0) * 0.2, -top.w * 0.85, ww * 1.4, top.w * 1.7), color: 'accent', shade: 0 });
  }
  return { shapes: out, anchors: [{ id: 'attach', kind: 'attach', x: 0, y: 0, angle: 0 }] };
};

// ---------------------------------------------------------------------------
// Connectors
// ---------------------------------------------------------------------------

export const connector: ComponentBuilder = (c) => {
  const L = c.num('length', 3 * c.u);
  const w = c.num('w', 0.8 * c.u);
  const style = c.str('style', 'neck');
  const out: ShapeDef[] = [];
  if (style === 'truss') {
    const rw = Math.max(w * 0.16, c.u * 0.12);
    out.push({ poly: rect(0, -w * 0.25, L, w * 0.5), color: 'dark', shade: 0.1 });
    out.push({ poly: rect(0, -w * 0.08, L, w * 0.16), color: 'metal', shade: -0.15 });
    const segs = Math.max(2, Math.round(L / (w * 1.4)));
    const segL = L / segs;
    for (let i = 0; i < segs; i++) {
      const x0 = i * segL;
      out.push({ poly: lineQuad(x0, -w + rw / 2, x0 + segL, w - rw / 2, rw * 0.55), color: 'metal', shade: -0.1 });
      out.push({ poly: lineQuad(x0, w - rw / 2, x0 + segL, -w + rw / 2, rw * 0.55), color: 'metal', shade: -0.2 });
      out.push({ poly: rect(x0 - rw * 0.3, -w, rw * 0.6, w * 2), color: 'metal', shade: 0 });
    }
    out.push({ poly: rect(0, -w, L, rw), color: 'metal', shade: 0.15 });
    out.push({ poly: rect(0, w - rw, L, rw), color: 'metal', shade: -0.05 });
  } else {
    const ch = Math.min(w * 0.3, L * 0.2);
    plate(out, chamferRect(0, -w, L, w, ch), { bevel: w * 0.16, light: 'port', shade: -0.04 });
    const ribs = Math.max(2, Math.round(L / (w * 0.8)));
    for (let i = 1; i < ribs; i++) {
      const x = (L * i) / ribs;
      out.push({ poly: rect(x - w * 0.05, -w * 0.84, w * 0.1, w * 1.68), color: 'dark', shade: 0.05, alpha: 0.7 });
    }
    for (const sgn of [-1, 1]) {
      out.push({ poly: rect(ch, sgn * w * 0.55 - w * 0.07, L - ch * 2, w * 0.14), color: 'metal', shade: sgn < 0 ? 0.15 : 0 });
    }
  }
  return {
    shapes: out,
    anchors: [
      { id: 'rear', kind: 'rear', x: 0, y: 0, angle: Math.PI, halfWidth: w },
      { id: 'front', kind: 'front', x: L, y: 0, angle: 0, halfWidth: w },
    ],
  };
};

// ---------------------------------------------------------------------------
// Armor plate (inner edge at y = 0 overlaps the hull, outer edge at y = -thickness)
// ---------------------------------------------------------------------------

export const armor: ComponentBuilder = (c) => {
  const L = c.num('length', 4 * c.u);
  const t = c.num('thickness', 0.5 * c.u);
  const slope = Math.min(t * 1.3, L * 0.3);
  const out: ShapeDef[] = [];
  const segs = Math.max(1, Math.round(L / (t * 4)));
  const segL = L / segs;
  const gap = Math.min(t * 0.12, segL * 0.05);
  for (let i = 0; i < segs; i++) {
    const x0 = i * segL + (i === 0 ? 0 : gap / 2);
    const x1 = (i + 1) * segL - (i === segs - 1 ? 0 : gap / 2);
    const s0 = i === 0 ? slope : 0;
    const s1 = i === segs - 1 ? slope : 0;
    const poly = clean([x0, t * 0.45, x0, 0, x0 + s0, -t, x1 - s1, -t, x1, 0, x1, t * 0.45]);
    plate(out, poly, { color: 'secondary', bevel: t * 0.22, light: 'core', rimShade: -0.45 });
    const bolts = Math.max(1, Math.round((x1 - x0) / (t * 1.6)));
    for (let k = 0; k < bolts; k++) {
      const bx = x0 + ((x1 - x0) * (k + 0.5)) / bolts;
      out.push({ poly: rect(bx - t * 0.07, -t * 0.62, t * 0.14, t * 0.14), color: 'dark', shade: 0.1 });
    }
  }
  return { shapes: out, anchors: [{ id: 'attach', kind: 'attach', x: L / 2, y: 0, angle: Math.PI / 2 }] };
};

// ---------------------------------------------------------------------------
// Wing / outrigger (root on y = 0, extends towards -y)
// ---------------------------------------------------------------------------

export const wing: ComponentBuilder = (c) => {
  const root = c.num('root', 4 * c.u);
  const span = c.num('span', 3 * c.u);
  const sweep = c.num('sweep', -1.5 * c.u);
  const tip = Math.min(c.num('tip', 1.2 * c.u), root * 0.95);
  const hardpoint = c.bool('hardpoint', true);
  const out: ShapeDef[] = [];
  const leTip = { x: root + sweep, y: -span };
  const tipCh = Math.min(tip * 0.35, span * 0.18);
  const leLen = Math.hypot(leTip.x - root, leTip.y);
  const f = tipCh / leLen;
  const poly = clean([
    0, 0,
    root, 0,
    leTip.x + (root - leTip.x) * f, leTip.y * (1 - f),
    leTip.x - tipCh, leTip.y,
    leTip.x - tip, leTip.y,
  ]);
  const b = Math.min(span, root) * c.style.bevel * 0.7;
  const deck = plate(out, poly, { bevel: b, light: 'core', shade: -0.02 });
  const lw = Math.max(c.u * 0.06, span * 0.02);
  out.push({ poly: lineQuad(root * 0.45, -b, leTip.x - tip * 0.5, -span * 0.9, lw), color: 'dark', shade: 0, alpha: 0.55 });
  out.push({ poly: lineQuad(root * 0.12, -b * 1.4, leTip.x - tip * 0.82, -span * 0.82, lw * 0.8), color: 'dark', shade: 0.05, alpha: 0.45 });
  if (c.lvl >= 2) {
    out.push({ poly: lineQuad(root * 0.75, -b, leTip.x - tip * 0.2, -span * 0.85, lw), color: 'dark', shade: 0, alpha: 0.4 });
  }
  if (c.style.accent === 'tips' || c.style.accent === 'chevron') {
    paintRegion(out, clipHalfPlane(deck, 0, 1, -span * 0.8), 'accent');
  } else if (c.style.accent === 'band') {
    paintRegion(out, clipHalfPlane(clipHalfPlane(deck, 0, 1, -span * 0.42), 0, -1, span * 0.56), 'accent');
  } else {
    out.push({ poly: lineQuad(root * 0.92, -b * 1.2, leTip.x - tipCh * 0.6, -span * 0.86, lw * 2.2), color: 'accent' });
  }
  out.push({ poly: rect(leTip.x - tip * 0.55, -span + b * 0.4, lw * 2.5, lw * 2.5), color: 'light', glow: true });
  const anchors: ComponentAnchor[] = [{ id: 'root', kind: 'attach', x: root / 2, y: 0, angle: Math.PI / 2 }];
  if (hardpoint) anchors.push({ id: 'tip', kind: 'mount', x: leTip.x - tip * 0.45, y: -span * 0.8, angle: 0, size: c.size });
  return { shapes: out, anchors };
};

// ---------------------------------------------------------------------------
// Cargo container and cargo bay
// ---------------------------------------------------------------------------

export function containerShapes(L: number, W: number, tone: ColorRole, detail: number): ShapeDef[] {
  const out: ShapeDef[] = [];
  plate(out, rect(-L / 2, -W / 2, L, W), { color: tone, bevel: Math.min(W, L) * 0.1, light: 'port', rimShade: -0.4 });
  const ribs = Math.max(2, Math.round((L / W) * 2 * detail + 1));
  for (let i = 1; i < ribs; i++) {
    const x = -L / 2 + (L * i) / ribs;
    out.push({ poly: rect(x - W * 0.025, -W * 0.42, W * 0.05, W * 0.84), color: tone, shade: -0.22 });
  }
  out.push({ poly: rect(-L / 2, -W / 2, L * 0.06, W), color: tone, shade: 0.12 });
  out.push({ poly: rect(L / 2 - L * 0.06, -W / 2, L * 0.06, W), color: tone, shade: 0.12 });
  return out;
}

export const cargoContainer: ComponentBuilder = (c) => {
  const L = c.num('length', 2.4 * c.u);
  const W = c.num('width', 1 * c.u);
  const tone = c.str('tone', 'cargoA') as ColorRole;
  return { shapes: containerShapes(L, W, tone, 0.6 + c.lvl * 0.2), anchors: [{ id: 'attach', kind: 'attach', x: 0, y: 0, angle: 0 }] };
};

export const cargoBay: ComponentBuilder = (c) => {
  const L = c.num('length', 10 * c.u);
  const w = c.num('w', 2.4 * c.u);
  const rows = Math.max(1, Math.round(c.num('rows', 1)));
  const cols = Math.max(1, Math.round(c.num('cols', 3)));
  const fill = c.num('fill', 1);
  const rng = new Rng(`bay:${c.num('variant', 0)}`);
  const out: ShapeDef[] = [];
  const bulk = Math.max(L * 0.045, w * 0.14);
  const railW = w * 0.09;
  const spineW = w * 0.1;
  const gap = Math.max(w * 0.035, c.u * 0.05);
  out.push({ poly: rect(0, -w * 0.97, L, w * 1.94), color: 'dark', shade: 0.06 });
  out.push({ poly: rect(bulk, -spineW, L - bulk * 2, spineW * 2), color: 'metal', shade: -0.05 });

  const innerX0 = bulk + gap;
  const innerL = L - bulk * 2 - gap * 2;
  const cellL = (innerL - gap * (cols - 1)) / cols;
  const sideW = w - railW - spineW - gap * 2;
  const cellW = (sideW - gap * (rows - 1)) / rows;
  const tones: ColorRole[] = ['cargoA', 'cargoB', 'cargoC', 'secondary'];
  let containers = 0;
  for (let ci = 0; ci < cols; ci++) {
    const cx = innerX0 + ci * (cellL + gap) + cellL / 2;
    for (const sgn of [-1, 1]) {
      for (let ri = 0; ri < rows; ri++) {
        if (rng.next() > fill) continue;
        const cy = sgn * (spineW + gap + ri * (cellW + gap) + cellW / 2);
        pushTransformed(out, containerShapes(cellL, cellW, rng.pick(tones), 0.7), { x: cx, y: cy });
        containers++;
      }
    }
    if (ci > 0) out.push({ poly: rect(cx - cellL / 2 - gap * 0.8, -w, gap * 0.6, w * 2), color: 'metal', shade: -0.2 });
  }
  for (const sgn of [-1, 1]) {
    plate(out, rect(0, sgn < 0 ? -w : w - railW, L, railW), { color: 'hull', bevel: railW * 0.25, light: 'none', shade: sgn < 0 ? 0.06 : -0.06 });
  }
  for (const x0 of [0, L - bulk]) {
    plate(out, chamferRect(x0, -w, x0 + bulk, w, 0), { bevel: Math.min(bulk, w) * 0.2, light: 'port' });
    out.push({ poly: rect(x0 + bulk * 0.3, -w * 0.6, bulk * 0.4, w * 1.2), color: 'accent', shade: 0, alpha: 0.9 });
  }
  return {
    shapes: out,
    anchors: [
      { id: 'rear', kind: 'rear', x: 0, y: 0, angle: Math.PI, halfWidth: w },
      { id: 'front', kind: 'front', x: L, y: 0, angle: 0, halfWidth: w },
    ],
    meta: { containers, containerVolume: cellL * cellW * cellW * 0.8 },
  };
};

// ---------------------------------------------------------------------------
// Engine (front part sits below the hull, nozzles point towards -x)
// ---------------------------------------------------------------------------

export function engineDimensions(u: number, lvl: number): { nozzles: number; halfWidth: number; front: number; housingRear: number } {
  const nozzles = lvl <= 1 ? 1 : lvl === 2 ? 2 : 3;
  const nw = u * 0.62;
  const gap = u * 0.2;
  const span = nozzles * nw * 2 + (nozzles - 1) * gap;
  return { nozzles, halfWidth: span / 2 + u * 0.24, front: u * 1.1, housingRear: -u * 1.1 };
}

export const engine: ComponentBuilder = (c) => {
  const u = c.u;
  const torch = c.str('variant', 'standard') === 'torch';
  const nozzleStyle = c.str('nozzle', c.style.nozzle);
  const dim = engineDimensions(u, c.lvl);
  const out: ShapeDef[] = [];
  const hw = dim.halfWidth;
  const x0 = dim.housingRear;
  const ch = hw * (0.15 + c.style.chamfer * 0.4);
  plate(out, chamferRect(x0, -hw, dim.front, hw, [ch, 0, 0, ch]), { color: 'secondary', bevel: hw * 0.16, light: 'port' });
  const ribs = 1 + c.lvl;
  for (let i = 0; i < ribs; i++) {
    const x = x0 + (dim.front - x0) * (0.15 + (0.35 * i) / Math.max(1, ribs));
    out.push({ poly: rect(x, -hw * 0.8, u * 0.08, hw * 1.6), color: 'dark', shade: 0.05, alpha: 0.7 });
  }
  const nl = u * (torch ? 1.25 : 0.85);
  const nw = u * 0.62;
  const gap = u * 0.2;
  const anchors: ComponentAnchor[] = [{ id: 'attach', kind: 'attach', x: dim.front * 0.5, y: 0, angle: 0 }];
  const ys: number[] = [];
  for (let i = 0; i < dim.nozzles; i++) ys.push(-((dim.nozzles - 1) * (nw * 2 + gap)) / 2 + i * (nw * 2 + gap));

  if (nozzleStyle === 'slot') {
    const sw = hw * 0.86;
    const nlS = nl * 0.7;
    plate(out, chamferRect(x0 - nlS, -sw, x0 + u * 0.1, sw, [nlS * 0.4, 0, 0, nlS * 0.4]), { color: 'metal', bevel: nlS * 0.2, light: 'port', shade: -0.05 });
    out.push({ poly: rect(x0 - nlS - u * 0.05, -sw * 0.82, u * 0.16, sw * 1.64), color: 'engine', glow: true, alpha: 0.9 });
    if (torch) out.push({ poly: rect(x0 - nlS * 0.5, -sw, u * 0.12, sw * 2), color: 'accent' });
    for (const y of ys) anchors.push({ id: `exhaust${anchors.length}`, kind: 'exhaust', x: x0 - nlS, y, angle: Math.PI, halfWidth: nw });
  } else {
    for (const y of ys) {
      const flare = nozzleStyle === 'round' ? 1.12 : 1;
      const bell: Polygon = nozzleStyle === 'round'
        ? clean([x0 + u * 0.1, y - nw * 0.78, x0 - nl + nw * 0.25, y - nw * flare, x0 - nl, y - nw * flare * 0.7, x0 - nl, y + nw * flare * 0.7, x0 - nl + nw * 0.25, y + nw * flare, x0 + u * 0.1, y + nw * 0.78])
        : rect(x0 - nl, y - nw, nl + u * 0.1, nw * 2);
      plate(out, bell, { color: 'metal', bevel: nw * 0.22, light: 'port', axisY: y, shade: -0.05 });
      const rings = 1 + Math.min(2, c.lvl);
      for (let r = 1; r <= rings; r++) {
        const rx = x0 - (nl * r) / (rings + 1);
        out.push({ poly: rect(rx, y - nw * 0.85, u * 0.06, nw * 1.7), color: 'dark', shade: 0.1, alpha: 0.8 });
      }
      if (torch) out.push({ poly: rect(x0 - nl * 0.45, y - nw * flare * 0.95, u * 0.14, nw * flare * 1.9), color: 'accent' });
      out.push({ poly: rect(x0 - nl - u * 0.04, y - nw * 0.62, u * 0.14, nw * 1.24), color: 'engine', glow: true, alpha: 0.9 });
      anchors.push({ id: `exhaust${anchors.length}`, kind: 'exhaust', x: x0 - nl, y, angle: Math.PI, halfWidth: nw });
    }
  }
  return { shapes: out, anchors };
};

// ---------------------------------------------------------------------------
// Maneuvering thruster (exhausts towards +x)
// ---------------------------------------------------------------------------

export const thruster: ComponentBuilder = (c) => {
  const u = c.u;
  const out: ShapeDef[] = [];
  const twin = c.lvl >= 2;
  const bw = u * (twin ? 0.62 : 0.38);
  plate(out, chamferRect(-u * 0.55, -bw, u * 0.12, bw, u * 0.12), { color: 'secondary', bevel: u * 0.08, light: 'port' });
  const ys = twin ? [-bw * 0.48, bw * 0.48] : [0];
  const anchors: ComponentAnchor[] = [{ id: 'attach', kind: 'attach', x: -u * 0.3, y: 0, angle: Math.PI }];
  for (const y of ys) {
    out.push({ poly: [u * 0.08, y - u * 0.16, u * 0.5, y - u * 0.24, u * 0.5, y + u * 0.24, u * 0.08, y + u * 0.16], color: 'metal', shade: -0.05 });
    out.push({ poly: rect(u * 0.46, y - u * 0.17, u * 0.07, u * 0.34), color: 'engine', glow: true, alpha: 0.8 });
    anchors.push({ id: `exhaust${anchors.length}`, kind: 'exhaust', x: u * 0.52, y, angle: 0, halfWidth: u * 0.22 });
  }
  return { shapes: out, anchors };
};

// ---------------------------------------------------------------------------
// Hardpoint / module connector
// ---------------------------------------------------------------------------

export const mount: ComponentBuilder = (c) => {
  const r = c.num('radius', 0.78 * c.u);
  const out: ShapeDef[] = [];
  plate(out, regularPolygon(0, 0, r, 8, Math.PI / 8), { color: 'secondary', bevel: r * 0.18, light: 'port', shade: -0.12 });
  out.push({ poly: regularPolygon(0, 0, r * 0.48, 8, Math.PI / 8), color: 'dark', shade: 0.08 });
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    out.push({ poly: regularPolygon(Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7, r * 0.09, 4, Math.PI / 4), color: 'metal', shade: 0.2 });
  }
  if (c.lvl >= 2) out.push({ poly: lineQuad(r * 0.2, 0, r * 0.75, 0, r * 0.1), color: 'accent', shade: 0 });
  return { shapes: out, anchors: [{ id: 'mount', kind: 'mount', x: 0, y: 0, angle: 0, size: c.size }] };
};

// ---------------------------------------------------------------------------
// Fixed weapons
// ---------------------------------------------------------------------------

export const laser: ComponentBuilder = (c) => {
  const u = c.u;
  const out: ShapeDef[] = [];
  plate(out, chamferRect(-u * 0.75, -u * 0.45, u * 0.5, u * 0.45, u * 0.16), { color: 'secondary', bevel: u * 0.1, light: 'port' });
  const n = c.lvl >= 2 ? 2 : 1;
  const ys = n === 1 ? [0] : [-u * 0.22, u * 0.22];
  const len = u * (1.9 + 0.25 * c.lvl);
  const anchors: ComponentAnchor[] = [{ id: 'mount', kind: 'attach', x: 0, y: 0, angle: 0 }];
  for (const y of ys) {
    out.push({ poly: rect(u * 0.3, y - u * 0.16, u * 0.6, u * 0.32), color: 'metal', shade: -0.15 });
    out.push({ poly: rect(u * 0.3, y - u * 0.08, len - u * 0.3, u * 0.16), color: 'metal', shade: 0.12 });
    for (let k = 0; k < c.lvl; k++) out.push({ poly: rect(u * (1.05 + k * 0.22), y - u * 0.12, u * 0.07, u * 0.24), color: 'dark', shade: 0.1 });
    out.push({ poly: rect(len - u * 0.12, y - u * 0.11, u * 0.16, u * 0.22), color: 'dark', rgb: RED, glow: true });
    anchors.push({ id: `muzzle${anchors.length}`, kind: 'muzzle', x: len + u * 0.04, y, angle: 0 });
  }
  if (c.lvl >= 3) for (const sgn of [-1, 1]) out.push({ poly: rect(-u * 0.6, sgn * u * 0.45 - (sgn < 0 ? u * 0.25 : 0), u * 0.8, u * 0.25), color: 'accent' });
  return { shapes: out, anchors };
};

export const railgun: ComponentBuilder = (c) => {
  const u = c.u;
  const out: ShapeDef[] = [];
  const rl = u * (2.8 + 0.45 * c.lvl);
  plate(out, chamferRect(-u * 0.95, -u * 0.52, u * 0.45, u * 0.52, u * 0.14), { color: 'secondary', bevel: u * 0.1, light: 'port' });
  out.push({ poly: rect(u * 0.2, -u * 0.1, rl - u * 0.2, u * 0.2), color: 'dark', shade: 0 });
  for (const sgn of [-1, 1]) out.push({ poly: rect(u * 0.2, sgn * u * 0.17 - u * 0.07, rl - u * 0.2, u * 0.14), color: 'metal', shade: sgn < 0 ? 0.2 : 0.02 });
  const coils = 3 + c.lvl;
  for (let k = 0; k < coils; k++) {
    const x = u * 0.5 + ((rl - u * 0.9) * k) / Math.max(1, coils - 1);
    out.push({ poly: rect(x, -u * 0.27, u * 0.1, u * 0.54), color: 'dark', rgb: COIL, glow: true, alpha: 0.85 });
  }
  if (c.lvl >= 2) {
    for (const sgn of [-1, 1]) out.push({ poly: chamferRect(u * 0.3, sgn < 0 ? -u * 0.42 : u * 0.27, u * 1.3, sgn < 0 ? -u * 0.27 : u * 0.42, u * 0.05), color: 'secondary', shade: 0.1 });
  }
  out.push({ poly: rect(rl - u * 0.1, -u * 0.24, u * 0.14, u * 0.48), color: 'metal', shade: -0.1 });
  return {
    shapes: out,
    anchors: [
      { id: 'mount', kind: 'attach', x: 0, y: 0, angle: 0 },
      { id: 'muzzle', kind: 'muzzle', x: rl + u * 0.05, y: 0, angle: 0 },
    ],
  };
};

export const miningLaser: ComponentBuilder = (c) => {
  const u = c.u;
  const out: ShapeDef[] = [];
  plate(out, chamferRect(-u * 0.65, -u * 0.48, u * 0.25, u * 0.48, u * 0.14), { color: 'secondary', bevel: u * 0.1, light: 'port' });
  const boomEnd = u * (1.6 + 0.2 * c.lvl);
  for (const sgn of [-1, 1]) out.push({ poly: rect(0, sgn * u * 0.24 - u * 0.05, boomEnd, u * 0.1), color: 'metal', shade: sgn < 0 ? 0.15 : 0 });
  const segs = 2 + c.lvl;
  for (let i = 0; i < segs; i++) {
    const x0 = (boomEnd * i) / segs;
    out.push({ poly: lineQuad(x0, -u * 0.22, x0 + boomEnd / segs, u * 0.22, u * 0.06), color: 'metal', shade: -0.15 });
  }
  const hx = boomEnd;
  const head = [hx, -u * 0.3, hx + u * 0.55, -u * 0.55, hx + u * 0.85, -u * 0.38, hx + u * 0.85, u * 0.38, hx + u * 0.55, u * 0.55, hx, u * 0.3];
  plate(out, head, { color: 'hull', bevel: u * 0.08, light: 'port', shade: -0.05 });
  out.push({ poly: lineQuad(hx + u * 0.15, -u * 0.36, hx + u * 0.45, -u * 0.5, u * 0.08), color: 'accent' });
  out.push({ poly: lineQuad(hx + u * 0.15, u * 0.36, hx + u * 0.45, u * 0.5, u * 0.08), color: 'accent' });
  out.push({ poly: regularPolygon(hx + u * 0.78, 0, u * 0.2, 6), color: 'dark', rgb: AMBER, glow: true });
  if (c.lvl >= 2) {
    for (const sgn of [-1, 1]) out.push({ poly: [hx + u * 0.6, sgn * u * 0.5, hx + u * 1.15, sgn * u * 0.34, hx + u * 1.1, sgn * u * 0.26, hx + u * 0.65, sgn * u * 0.34], color: 'metal', shade: 0.05 });
  }
  return {
    shapes: out,
    anchors: [
      { id: 'mount', kind: 'attach', x: 0, y: 0, angle: 0 },
      { id: 'muzzle', kind: 'muzzle', x: hx + u * 0.9, y: 0, angle: 0 },
    ],
  };
};

// ---------------------------------------------------------------------------
// Turret (static base + rotating head)
// ---------------------------------------------------------------------------

export const turret: ComponentBuilder = (c) => {
  const r = c.u * (1 + c.lvl * 0.08);
  const weapon = c.str('weapon', 'laser');
  const base: ShapeDef[] = [];
  plate(base, regularPolygon(0, 0, r * 1.08, 8, Math.PI / 8), { color: 'secondary', bevel: r * 0.14, light: 'port', shade: -0.15 });
  base.push({ poly: regularPolygon(0, 0, r * 0.9, 16), color: 'dark', shade: 0.05 });

  const head: ShapeDef[] = [];
  const barrels = c.lvl === 0 ? 1 : c.lvl === 3 ? 3 : 2;
  const spread = r * 0.3;
  const ys = barrels === 1 ? [0] : Array.from({ length: barrels }, (_, i) => -spread + (2 * spread * i) / (barrels - 1));
  const anchors: ComponentAnchor[] = [{ id: 'pivot', kind: 'pivot', x: 0, y: 0, angle: 0 }];
  const bl = weapon === 'railgun' ? r * 2 : weapon === 'miningLaser' ? r * 1.05 : r * 1.4;
  for (const y of ys) {
    if (weapon === 'railgun') {
      head.push({ poly: rect(0, y - r * 0.1, bl, r * 0.2), color: 'dark', shade: 0.05 });
      head.push({ poly: rect(0, y - r * 0.13, bl, r * 0.07), color: 'metal', shade: 0.2 });
      head.push({ poly: rect(0, y + r * 0.06, bl, r * 0.07), color: 'metal', shade: 0 });
      head.push({ poly: rect(bl * 0.55, y - r * 0.15, r * 0.08, r * 0.3), color: 'dark', rgb: COIL, glow: true });
    } else if (weapon === 'miningLaser') {
      head.push({ poly: rect(0, y - r * 0.09, bl, r * 0.18), color: 'metal', shade: 0.05 });
      head.push({ poly: [bl * 0.8, y - r * 0.22, bl * 1.1, y - r * 0.18, bl * 1.1, y + r * 0.18, bl * 0.8, y + r * 0.22], color: 'hull', shade: 0 });
      head.push({ poly: rect(bl * 1.06, y - r * 0.09, r * 0.1, r * 0.18), color: 'dark', rgb: AMBER, glow: true });
    } else {
      head.push({ poly: rect(0, y - r * 0.08, bl, r * 0.16), color: 'metal', shade: 0.12 });
      head.push({ poly: rect(r * 0.4, y - r * 0.12, r * 0.4, r * 0.24), color: 'metal', shade: -0.12 });
      head.push({ poly: rect(bl - r * 0.1, y - r * 0.1, r * 0.14, r * 0.2), color: 'dark', rgb: RED, glow: true });
    }
    anchors.push({ id: `muzzle${anchors.length}`, kind: 'muzzle', x: bl + r * 0.08, y, angle: 0 });
  }
  const housing = weapon === 'railgun'
    ? chamferRect(-r * 0.85, -r * 0.6, r * 0.55, r * 0.6, r * 0.18)
    : weapon === 'miningLaser'
      ? regularPolygon(0, 0, r * 0.72, 6, 0)
      : chamferRect(-r * 0.78, -r * 0.62, r * 0.5, r * 0.62, r * (0.2 + c.style.chamfer * 0.3));
  plate(head, housing, { color: 'hull', bevel: r * 0.12, light: 'port', shade: 0.04 });
  head.push({ poly: rect(-r * 0.55, -r * 0.18, r * 0.3, r * 0.36), color: 'dark', shade: 0.15 });
  if (c.lvl >= 1) head.push({ poly: rect(-r * 0.2, -r * 0.5, r * 0.5, r * 0.08), color: 'accent' });
  return { shapes: base, head: { pivot: { x: 0, y: 0 }, shapes: head }, anchors };
};

// ---------------------------------------------------------------------------
// Sensors and antennas
// ---------------------------------------------------------------------------

export const sensor: ComponentBuilder = (c) => {
  const u = c.u;
  const R = u * (0.95 + 0.18 * c.lvl);
  const base: ShapeDef[] = [];
  plate(base, regularPolygon(0, 0, u * 0.5, 8, Math.PI / 8), { color: 'secondary', bevel: u * 0.08, light: 'port' });
  const head: ShapeDef[] = [];
  const dish = (cx: number, radius: number): Polygon => {
    const pts: Polygon = [];
    const a = 1.15;
    const steps = 10;
    for (let i = 0; i <= steps; i++) {
      const t = -a + (2 * a * i) / steps;
      pts.push(cx + Math.cos(t) * radius, Math.sin(t) * radius);
    }
    for (let i = steps; i >= 0; i--) {
      const t = -a + (2 * a * i) / steps;
      pts.push(cx + Math.cos(t) * radius * 0.72 + radius * 0.12, Math.sin(t) * radius * 0.86);
    }
    return pts;
  };
  head.push({ poly: lineQuad(-R * 0.1, 0, R * 0.35, 0, u * 0.12), color: 'metal', shade: 0 });
  const d = dish(-R * 0.62, R);
  head.push({ poly: d, color: 'hull', shade: 0.1 });
  head.push({ poly: insetPolygon(d, R * 0.04) ?? d, color: 'hull', shade: 0.22 });
  if (c.lvl >= 2) for (const t of [-0.6, 0, 0.6]) head.push({ poly: lineQuad(-R * 0.62 + Math.cos(t) * R * 0.75, Math.sin(t) * R * 0.75, -R * 0.62 + Math.cos(t) * R, Math.sin(t) * R, u * 0.06), color: 'dark', shade: 0.1 });
  head.push({ poly: lineQuad(R * 0.05, 0, R * 0.55, 0, u * 0.07), color: 'metal', shade: 0.1 });
  head.push({ poly: regularPolygon(R * 0.58, 0, u * 0.12, 4), color: 'light', glow: true });
  if (c.lvl >= 3) {
    const d2 = dish(-R * 0.9, R * 0.45);
    head.push({ poly: transformPolygon(d2, { x: 0, y: 0, rotation: Math.PI }), color: 'secondary', shade: 0.1 });
  }
  return { shapes: base, head: { pivot: { x: 0, y: 0 }, shapes: head }, anchors: [{ id: 'mount', kind: 'attach', x: 0, y: 0, angle: 0 }] };
};

export const antenna: ComponentBuilder = (c) => {
  const u = c.u;
  const out: ShapeDef[] = [];
  plate(out, chamferRect(-u * 0.55, -u * 0.38, u * 0.45, u * 0.38, u * 0.1), { color: 'secondary', bevel: u * 0.08, light: 'port' });
  const masts = c.lvl >= 2 ? [-u * 0.2, u * 0.2] : [0];
  const len = u * (2.1 + 0.35 * c.lvl);
  for (const y of masts) {
    out.push({ poly: rect(u * 0.2, y - u * 0.045, len, u * 0.09), color: 'metal', shade: 0.15 });
    const bars = 4 + c.lvl;
    for (let i = 0; i < bars; i++) {
      const x = u * 0.6 + ((len - u * 0.6) * i) / bars;
      const half = u * (0.42 - (0.25 * i) / bars);
      out.push({ poly: rect(x, y - half, u * 0.06, half * 2), color: 'metal', shade: -0.05 });
    }
    out.push({ poly: regularPolygon(len + u * 0.22, y, u * 0.09, 4), color: 'light', glow: true });
  }
  return { shapes: out, anchors: [{ id: 'mount', kind: 'attach', x: 0, y: 0, angle: 0 }] };
};

// ---------------------------------------------------------------------------
// Hangar module (bay mouth towards +x)
// ---------------------------------------------------------------------------

export const hangar: ComponentBuilder = (c) => {
  const u = c.u;
  const bays = c.lvl >= 2 ? 2 : 1;
  const L = c.num('length', u * 3.2);
  const bw = c.num('w', u * 1.25);
  const w = bw * bays + u * 0.15 * (bays - 1);
  const out: ShapeDef[] = [];
  const ch = w * 0.2;
  plate(out, chamferRect(-L / 2, -w, L / 2, w, [ch, 0, 0, ch]), { color: 'secondary', bevel: Math.min(w, L) * 0.1, light: 'port' });
  const anchors: ComponentAnchor[] = [{ id: 'attach', kind: 'attach', x: 0, y: 0, angle: 0 }];
  for (let i = 0; i < bays; i++) {
    const cy = -w + bw + i * (bw * 2 + u * 0.15);
    const iw = bw * 0.7;
    out.push({ poly: rect(-L * 0.25, cy - iw, L * 0.75, iw * 2), color: 'dark', shade: -0.1 });
    for (let k = 0; k < 4; k++) {
      const x = -L * 0.18 + (L * 0.6 * k) / 4;
      out.push({ poly: rect(x, cy - iw * 0.85, u * 0.1, u * 0.1), color: 'light', glow: true, alpha: 0.9 });
      out.push({ poly: rect(x, cy + iw * 0.85 - u * 0.1, u * 0.1, u * 0.1), color: 'light', glow: true, alpha: 0.9 });
    }
    out.push({ poly: rect(L / 2 - u * 0.12, cy - iw * 1.05, u * 0.12, iw * 2.1), color: 'accent' });
    anchors.push({ id: `launch${i}`, kind: 'muzzle', x: L / 2, y: cy, angle: 0 });
  }
  return { shapes: out, anchors };
};

export const DEFAULT_BUILDERS: Readonly<Record<string, ComponentBuilder>> = {
  hullSegment,
  cockpit,
  bridge,
  connector,
  armor,
  wing,
  cargoContainer,
  cargoBay,
  engine,
  thruster,
  mount,
  laser,
  railgun,
  miningLaser,
  turret,
  sensor,
  antenna,
  hangar,
};
