import { Container, Texture, TilingSprite } from 'pixi.js';
import { Rng } from '../core/math/rng';
import type { Camera } from './Camera';

interface Layer {
  sprite: TilingSprite;
  parallax: number;
}

/**
 * Screen space star background with three parallax layers. Star textures are
 * generated from a seed, so the background is reproducible.
 */
export class Starfield extends Container {
  private readonly layers: Layer[] = [];

  constructor(seed = 'starfield', width = 800, height = 600) {
    super();
    this.label = 'starfield';
    const rng = new Rng(seed);
    const defs = [
      { size: 512, count: 260, maxR: 0.9, alpha: 0.55, parallax: 0.02 },
      { size: 512, count: 90, maxR: 1.4, alpha: 0.8, parallax: 0.06 },
      { size: 1024, count: 40, maxR: 2.1, alpha: 1, parallax: 0.14 },
    ];
    for (const d of defs) {
      const sprite = new TilingSprite({ texture: Texture.from(starCanvas(rng.fork(String(d.parallax)), d.size, d.count, d.maxR, d.alpha)), width, height });
      this.addChild(sprite);
      this.layers.push({ sprite, parallax: d.parallax });
    }
  }

  resize(width: number, height: number): void {
    for (const l of this.layers) {
      l.sprite.width = width;
      l.sprite.height = height;
    }
  }

  /** Scrolls the layers with the camera; the parallax is in screen pixels per world meter at zoom 1. */
  update(camera: Camera): void {
    const z = Math.max(0.15, Math.min(3, Math.sqrt(camera.zoom)));
    for (const l of this.layers) {
      l.sprite.tilePosition.set(-camera.x * l.parallax * z * 10, -camera.y * l.parallax * z * 10);
    }
  }

  override destroy(): void {
    for (const l of this.layers) l.sprite.texture.destroy(true);
    super.destroy({ children: true });
  }
}

function starCanvas(rng: Rng, size: number, count: number, maxR: number, alpha: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const tints = ['255,255,255', '200,220,255', '255,236,210', '180,200,255', '255,210,190'];
  for (let i = 0; i < count; i++) {
    const x = rng.next() * size;
    const y = rng.next() * size;
    const r = 0.3 + rng.next() ** 3 * maxR;
    const tint = tints[Math.floor(rng.next() * tints.length)] ?? '255,255,255';
    const a = alpha * (0.35 + rng.next() * 0.65);
    if (r > 1.2) {
      const grad = g.createRadialGradient(x, y, 0, x, y, r * 3);
      grad.addColorStop(0, `rgba(${tint},${a * 0.35})`);
      grad.addColorStop(1, `rgba(${tint},0)`);
      g.fillStyle = grad;
      g.fillRect(x - r * 3, y - r * 3, r * 6, r * 6);
    }
    g.fillStyle = `rgba(${tint},${a})`;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  return c;
}
