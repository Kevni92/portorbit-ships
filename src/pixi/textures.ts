import { Texture } from 'pixi.js';

export type EffectTextureId = 'glow' | 'flame' | 'beam' | 'ring' | 'spark' | 'star';

const cache = new Map<EffectTextureId, Texture>();

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d') as CanvasRenderingContext2D];
}

function draw(id: EffectTextureId): HTMLCanvasElement {
  switch (id) {
    case 'glow': {
      const [c, g] = canvas(64, 64);
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.25, 'rgba(255,255,255,0.65)');
      grad.addColorStop(0.6, 'rgba(255,255,255,0.15)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      return c;
    }
    case 'flame': {
      // Exhaust plume pointing towards +x; anchored at the left edge.
      const [c, g] = canvas(128, 32);
      const img = g.createImageData(128, 32);
      for (let x = 0; x < 128; x++) {
        const t = x / 127;
        const width = (1 - t) ** 0.7 * 0.5 + 0.04;
        for (let y = 0; y < 32; y++) {
          const v = Math.abs(y - 15.5) / 16;
          const edge = Math.max(0, 1 - v / width);
          const a = edge ** 1.6 * (1 - t) ** 1.3;
          const core = Math.max(0, 1 - v / (width * 0.45)) * (1 - t) ** 2.4;
          const i = (y * 128 + x) * 4;
          const w = Math.min(1, core * 1.2);
          img.data[i] = 255;
          img.data[i + 1] = Math.round(255 * (0.75 + 0.25 * w));
          img.data[i + 2] = Math.round(255 * (0.6 + 0.4 * w));
          img.data[i + 3] = Math.round(255 * Math.min(1, a + core * 0.6));
        }
      }
      g.putImageData(img, 0, 0);
      return c;
    }
    case 'beam': {
      const [c, g] = canvas(64, 16);
      const grad = g.createLinearGradient(0, 0, 0, 16);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
      grad.addColorStop(0.5, 'rgba(255,255,255,1)');
      grad.addColorStop(0.65, 'rgba(255,255,255,0.55)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 16);
      return c;
    }
    case 'ring': {
      const [c, g] = canvas(128, 128);
      const grad = g.createRadialGradient(64, 64, 40, 64, 64, 64);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.6, 'rgba(255,255,255,0.9)');
      grad.addColorStop(0.75, 'rgba(255,255,255,0.4)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
      return c;
    }
    case 'spark': {
      const [c, g] = canvas(32, 8);
      const grad = g.createLinearGradient(0, 0, 32, 0);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.7, 'rgba(255,255,255,0.8)');
      grad.addColorStop(1, 'rgba(255,255,255,1)');
      g.fillStyle = grad;
      g.beginPath();
      g.ellipse(16, 4, 16, 3, 0, 0, Math.PI * 2);
      g.fill();
      return c;
    }
    case 'star': {
      const [c, g] = canvas(16, 16);
      const grad = g.createRadialGradient(8, 8, 0, 8, 8, 8);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.3, 'rgba(255,255,255,0.6)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 16, 16);
      return c;
    }
  }
}

/** Lazily created, shared white textures that are tinted per effect. */
export function effectTexture(id: EffectTextureId): Texture {
  let t = cache.get(id);
  if (!t) {
    t = Texture.from(draw(id));
    cache.set(id, t);
  }
  return t;
}

export function destroyEffectTextures(): void {
  for (const t of cache.values()) t.destroy(true);
  cache.clear();
}
