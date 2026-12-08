import type { ShapeDef } from '../model/component';
import type { ColorRole } from '../model/palette';
import { type Polygon, polygonArea, transformPolygon } from '../math/polygon';

export function signedArea(poly: Polygon): number {
  let a = 0;
  const n = poly.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += (poly[i * 2] as number) * (poly[j * 2 + 1] as number) - (poly[j * 2] as number) * (poly[i * 2 + 1] as number);
  }
  return a / 2;
}

/**
 * Offsets a (mostly convex) polygon inwards by `d` using edge offset intersection.
 * Returns null if the result degenerates, so callers can skip the detail layer.
 */
export function insetPolygon(poly: Polygon, d: number): Polygon | null {
  const n = poly.length / 2;
  if (n < 3 || d <= 0) return poly.slice();
  const area = signedArea(poly);
  const sign = area > 0 ? 1 : -1;
  const lines: { px: number; py: number; dx: number; dy: number }[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const x0 = poly[i * 2] as number;
    const y0 = poly[i * 2 + 1] as number;
    const dx = (poly[j * 2] as number) - x0;
    const dy = (poly[j * 2 + 1] as number) - y0;
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) continue;
    const nx = (-dy / len) * sign;
    const ny = (dx / len) * sign;
    lines.push({ px: x0 + nx * d, py: y0 + ny * d, dx, dy });
  }
  const m = lines.length;
  if (m < 3) return null;
  const out: Polygon = [];
  for (let i = 0; i < m; i++) {
    const a = lines[(i - 1 + m) % m] as (typeof lines)[number];
    const b = lines[i] as (typeof lines)[number];
    const den = a.dx * b.dy - a.dy * b.dx;
    if (Math.abs(den) < 1e-9) {
      out.push(b.px, b.py);
      continue;
    }
    const t = ((b.px - a.px) * b.dy - (b.py - a.py) * b.dx) / den;
    out.push(a.px + a.dx * t, a.py + a.dy * t);
  }
  const newArea = signedArea(out);
  if (Math.sign(newArea) !== Math.sign(area) || Math.abs(newArea) >= Math.abs(area) || Math.abs(newArea) < Math.abs(area) * 0.02) {
    return null;
  }
  return out;
}

/** Sutherland-Hodgman clip keeping the part where nx*x + ny*y <= c. */
export function clipHalfPlane(poly: Polygon, nx: number, ny: number, c: number): Polygon {
  const out: Polygon = [];
  const n = poly.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = poly[i * 2] as number;
    const ay = poly[i * 2 + 1] as number;
    const bx = poly[j * 2] as number;
    const by = poly[j * 2 + 1] as number;
    const da = nx * ax + ny * ay - c;
    const db = nx * bx + ny * by - c;
    if (da <= 0) out.push(ax, ay);
    if (da <= 0 !== db <= 0) {
      const t = da / (da - db);
      out.push(ax + (bx - ax) * t, ay + (by - ay) * t);
    }
  }
  return out;
}

export interface PlateOptions {
  color?: ColorRole;
  shade?: number;
  /** Absolute rim width in meters. */
  bevel: number;
  rimShade?: number;
  /** Lit half: 'port' lights y < axisY, 'core' adds a raised lighter core, 'none'. */
  light?: 'port' | 'core' | 'both' | 'none';
  axisY?: number;
}

/**
 * Adds a beveled plate: dark rim, base deck and a lit area. This is the central
 * shading convention that gives all components the same sense of depth.
 */
export function plate(out: ShapeDef[], poly: Polygon, o: PlateOptions): Polygon {
  const color = o.color ?? 'hull';
  const shade = o.shade ?? 0;
  out.push({ poly, color, shade: shade + (o.rimShade ?? -0.42) });
  const deck = insetPolygon(poly, o.bevel);
  if (!deck) return poly;
  out.push({ poly: deck, color, shade });
  const light = o.light ?? 'port';
  if (light === 'port' || light === 'both') {
    const lit = clipHalfPlane(deck, 0, 1, o.axisY ?? 0);
    if (lit.length >= 6 && polygonArea(lit) > 1e-6) out.push({ poly: lit, color, shade: shade + 0.1 });
  }
  if (light === 'core' || light === 'both') {
    const core = insetPolygon(deck, o.bevel * 1.2);
    if (core) out.push({ poly: core, color, shade: shade + 0.08 });
  }
  return deck;
}

export function pushTransformed(out: ShapeDef[], shapes: ShapeDef[], t: { x: number; y: number; rotation?: number; scale?: number; mirrorY?: boolean }): void {
  for (const s of shapes) out.push({ ...s, poly: transformPolygon(s.poly, t) });
}

/** A thin line segment as polygon (for panel lines, struts and rails). */
export function lineQuad(x0: number, y0: number, x1: number, y1: number, width: number): Polygon {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * (width / 2);
  const ny = (dx / len) * (width / 2);
  return [x0 + nx, y0 + ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny, x0 - nx, y0 - ny];
}

/** Returns the half width of a trapezoid edge at x, interpolated between rear (x0,w0) and front (x1,w1). */
export const widthAt = (x: number, x0: number, w0: number, x1: number, w1: number): number =>
  x1 === x0 ? w0 : w0 + ((w1 - w0) * (x - x0)) / (x1 - x0);
