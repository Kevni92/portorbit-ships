import { GraphicsContext } from 'pixi.js';
import { polygonArea } from '../core/math/polygon';
import type { ComponentGeometry, ShapeDef } from '../core/model/component';
import { type Palette, paletteKey, shadeColor } from '../core/model/palette';

export type DetailLevel = 'high' | 'low';
export type GeometryPart = 'base' | 'head';

export function shapeColor(shape: ShapeDef, palette: Palette): number {
  return shape.rgb ?? shadeColor(palette.colors[shape.color], shape.shade ?? 0);
}

/**
 * Converts renderer independent component geometry into shared Pixi GraphicsContexts.
 * Identical components with identical paint share a single context, so a fleet of the
 * same ship type only tessellates its parts once.
 */
export class GeometryCache {
  private readonly contexts = new Map<string, GraphicsContext>();
  private readonly paletteKeys = new WeakMap<Palette, string>();

  get(geo: ComponentGeometry, palette: Palette, part: GeometryPart = 'base', detail: DetailLevel = 'high'): GraphicsContext {
    let pk = this.paletteKeys.get(palette);
    if (!pk) {
      pk = paletteKey(palette);
      this.paletteKeys.set(palette, pk);
    }
    const key = `${geo.key}#${pk}#${part}#${detail}`;
    let ctx = this.contexts.get(key);
    if (!ctx) {
      ctx = new GraphicsContext();
      const shapes = part === 'head' ? geo.head?.shapes ?? [] : geo.shapes;
      const b = geo.bounds;
      const minArea = detail === 'low' ? (b.maxX - b.minX) * (b.maxY - b.minY) * 0.012 : 0;
      shapes.forEach((s, i) => {
        if (minArea > 0 && i > 0 && polygonArea(s.poly) < minArea) return;
        ctx!.poly(s.poly, true).fill({ color: shapeColor(s, palette), alpha: s.alpha ?? 1 });
      });
      this.contexts.set(key, ctx);
    }
    return ctx;
  }

  get size(): number {
    return this.contexts.size;
  }

  /** Destroys all contexts. Only call when no Graphics use them anymore. */
  clear(): void {
    for (const c of this.contexts.values()) c.destroy();
    this.contexts.clear();
  }
}
