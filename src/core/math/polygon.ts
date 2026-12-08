import type { Vec2 } from './vec2';

/** Flat polygon point list [x0, y0, x1, y1, ...] in meters, compatible with PixiJS `poly()`. */
export type Polygon = number[];

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export const emptyBounds = (): Bounds => ({ minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });

export function boundsOf(points: Polygon, into: Bounds = emptyBounds()): Bounds {
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i] as number;
    const y = points[i + 1] as number;
    if (x < into.minX) into.minX = x;
    if (y < into.minY) into.minY = y;
    if (x > into.maxX) into.maxX = x;
    if (y > into.maxY) into.maxY = y;
  }
  return into;
}

export function pointInPolygon(p: Vec2, poly: Polygon): boolean {
  let inside = false;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i * 2] as number;
    const yi = poly[i * 2 + 1] as number;
    const xj = poly[j * 2] as number;
    const yj = poly[j * 2 + 1] as number;
    if (yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function polygonArea(poly: Polygon): number {
  let area = 0;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    area += ((poly[j * 2] as number) + (poly[i * 2] as number)) * ((poly[j * 2 + 1] as number) - (poly[i * 2 + 1] as number));
  }
  return Math.abs(area / 2);
}

/** Applies translation, rotation, uniform scale and optional mirroring across the local x axis. */
export function transformPolygon(
  poly: Polygon,
  t: { x: number; y: number; rotation?: number; scale?: number; mirrorY?: boolean },
): Polygon {
  const c = Math.cos(t.rotation ?? 0);
  const s = Math.sin(t.rotation ?? 0);
  const k = t.scale ?? 1;
  const my = t.mirrorY ? -1 : 1;
  const out: Polygon = new Array(poly.length);
  for (let i = 0; i < poly.length; i += 2) {
    const px = (poly[i] as number) * k;
    const py = (poly[i + 1] as number) * k * my;
    out[i] = px * c - py * s + t.x;
    out[i + 1] = px * s + py * c + t.y;
  }
  // Mirroring flips the winding order; reverse to keep polygons consistently oriented.
  return t.mirrorY ? reverseWinding(out) : out;
}

export function reverseWinding(poly: Polygon): Polygon {
  const out: Polygon = [];
  for (let i = poly.length - 2; i >= 0; i -= 2) out.push(poly[i] as number, poly[i + 1] as number);
  return out;
}

/** Builds a polygon symmetric around the x axis from its upper (y < 0) half, given from rear to front. */
export function mirrorHalf(upper: [number, number][]): Polygon {
  const out: Polygon = [];
  for (const [x, y] of upper) out.push(x, y);
  for (let i = upper.length - 1; i >= 0; i--) {
    const pt = upper[i] as [number, number];
    if (Math.abs(pt[1]) > 1e-9) out.push(pt[0], -pt[1]);
  }
  return out;
}

export function rect(x: number, y: number, w: number, h: number): Polygon {
  return [x, y, x + w, y, x + w, y + h, x, y + h];
}

export function centeredRect(cx: number, cy: number, w: number, h: number): Polygon {
  return rect(cx - w / 2, cy - h / 2, w, h);
}

export function regularPolygon(cx: number, cy: number, r: number, sides: number, rotation = 0): Polygon {
  const out: Polygon = [];
  for (let i = 0; i < sides; i++) {
    const a = rotation + (i / sides) * Math.PI * 2;
    out.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  return out;
}

/** Rectangle with chamfered corners; `c` may be a single value or [rearLeft, frontLeft, frontRight, rearRight]. */
export function chamferRect(x0: number, y0: number, x1: number, y1: number, c: number | [number, number, number, number]): Polygon {
  const [a, b, d, e] = typeof c === 'number' ? [c, c, c, c] : c;
  return [x0, y0 + a, x0 + a, y0, x1 - b, y0, x1, y0 + b, x1, y1 - d, x1 - d, y1, x0 + e, y1, x0, y1 - e];
}
