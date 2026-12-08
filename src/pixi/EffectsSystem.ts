import { Container, Sprite } from 'pixi.js';
import type { ShipController } from '../core/controller/ShipController';
import type { ShipEventBus } from '../core/controller/ShipController';
import type { WeaponFiredEvent } from '../core/events/events';
import type { Vec2 } from '../core/math/vec2';
import type { ShipView } from './ShipView';
import { type EffectTextureId, effectTexture } from './textures';

export const EFFECT_COLORS = {
  laser: 0xff4a3a,
  railgun: 0x9fd8ff,
  turret: 0xffc46b,
  mining: 0xffb347,
  shield: 0x66ccff,
  spark: 0xffd08a,
  explosion: 0xff8a3a,
  hyper: 0xa8c8ff,
} as const;

const SIZE_SCALE: Record<string, number> = { S: 1, M: 2.5, L: 6, H: 15 };

/** Result of a hit test along a shot segment. Returning a point ends the shot there. */
export interface HitResult {
  point: Vec2;
  /** Suppresses the default impact sparks (e.g. when a shield hit event draws its own effect). */
  silent?: boolean;
}

/**
 * Called for beams once and for projectiles every frame with the travelled segment.
 * The game performs collision tests and applies damage here.
 */
export type HitResolver = (shot: WeaponFiredEvent, from: Vec2, to: Vec2) => HitResult | null;

export interface EffectsOptions {
  maxParticles?: number;
  /** Finds the view of a ship (shield flashes). */
  viewOf?: (shipId: string) => ShipView | undefined;
  /** Finds the controller of a ship (mining beams, hyperjump flashes). */
  shipOf?: (shipId: string) => ShipController | undefined;
  hitResolver?: HitResolver;
}

interface Particle {
  sprite: Sprite;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  alpha: number;
  grow: number;
  drag: number;
  baseW: number;
  baseH: number;
  stretch: boolean;
}

interface Projectile {
  shot: WeaponFiredEvent;
  sprite: Sprite;
  x: number;
  y: number;
  vx: number;
  vy: number;
  travelled: number;
}

interface MiningBeam {
  shipId: string;
  slotId: string;
  target: Vec2;
  beam: Sprite;
  glow: Sprite;
}

export interface EffectStats {
  particles: number;
  projectiles: number;
  miningBeams: number;
  dropped: number;
}

/**
 * Event driven visual effects: muzzle flashes, beams, projectiles, impacts, shield
 * flashes, explosions, mining beams and hyperjump flashes. Sprites are pooled and the
 * number of live particles is capped.
 */
export class EffectsSystem {
  readonly container = new Container();
  maxParticles: number;
  hitResolver: HitResolver | undefined;
  viewOf: ((shipId: string) => ShipView | undefined) | undefined;
  shipOf: ((shipId: string) => ShipController | undefined) | undefined;

  private readonly particles: Particle[] = [];
  private readonly pool: Sprite[] = [];
  private readonly projectiles: Projectile[] = [];
  private readonly mining = new Map<string, MiningBeam>();
  private dropped = 0;
  private time = 0;

  constructor(opts: EffectsOptions = {}) {
    this.maxParticles = opts.maxParticles ?? 1500;
    this.viewOf = opts.viewOf;
    this.shipOf = opts.shipOf;
    this.hitResolver = opts.hitResolver;
    this.container.label = 'effects';
    this.container.blendMode = 'add';
  }

  /** Subscribes to all effect relevant events of a bus. Returns an unsubscribe function. */
  attach(bus: ShipEventBus): () => void {
    const offs = [
      bus.on('weaponFired', (e) => this.onWeaponFired(e)),
      bus.on('shieldHit', (e) => {
        const strength = Math.min(1, e.absorbed / 40);
        this.viewOf?.(e.shipId)?.flashShield(e.localPoint, strength);
        this.burst(e.worldPoint, EFFECT_COLORS.shield, 4, 6 + 10 * strength, 0.25, 0.25);
      }),
      bus.on('hullHit', (e) => {
        const s = Math.min(3, 0.6 + e.damage / 30);
        this.glow(e.worldPoint, EFFECT_COLORS.spark, 2.2 * s, 0.18);
        this.burst(e.worldPoint, EFFECT_COLORS.spark, Math.round(5 + 4 * s), 10 * s, 0.35, 0.3 * s);
      }),
      bus.on('shipDestroyed', (e) => this.explosion(e.worldPoint, e.radius)),
      bus.on('miningLaser', (e) => {
        const key = `${e.shipId}/${e.slotId}`;
        if (e.active) this.startMining(key, e.shipId, e.slotId, e.target);
        else this.stopMining(key);
      }),
      bus.on('miningTick', (e) => {
        const key = `${e.shipId}/${e.slotId}`;
        const m = this.mining.get(key);
        if (m) m.target = { ...e.target };
        this.burst(e.target, EFFECT_COLORS.mining, 3, 6, 0.4, 0.25);
      }),
      bus.on('hyperjump', (e) => {
        if (e.phase !== 'executed') return;
        const ship = this.shipOf?.(e.shipId);
        if (!ship) return;
        const L = ship.definition.dimensions.length;
        const p = ship.state.position;
        this.glow(p, EFFECT_COLORS.hyper, L * 3, 0.6);
        this.ring(p, EFFECT_COLORS.hyper, L * 0.5, L * 4, 0.7);
      }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }

  private onWeaponFired(e: WeaponFiredEvent): void {
    const k = SIZE_SCALE[e.size] ?? 1;
    const color = e.weaponType === 'laser' ? EFFECT_COLORS.laser : e.weaponType === 'railgun' ? EFFECT_COLORS.railgun : EFFECT_COLORS.turret;
    this.glow(e.origin, color, 1.6 * k, 0.09);
    if (e.projectileSpeed <= 0) {
      const end = { x: e.origin.x + e.direction.x * e.range, y: e.origin.y + e.direction.y * e.range };
      const hit = this.hitResolver?.(e, e.origin, end) ?? null;
      const to = hit?.point ?? end;
      this.beam(e.origin, to, color, 0.35 * k, 0.12);
      if (hit && !hit.silent) this.burst(hit.point, color, 5, 8 * k, 0.3, 0.3 * k);
      return;
    }
    const sprite = this.acquire('spark');
    if (!sprite) return;
    sprite.tint = color;
    sprite.anchor.set(0.9, 0.5);
    sprite.rotation = Math.atan2(e.direction.y, e.direction.x);
    sprite.width = 2.4 * k * (e.weaponType === 'railgun' ? 2 : 1);
    sprite.height = 0.45 * k;
    sprite.alpha = 1;
    sprite.position.set(e.origin.x, e.origin.y);
    this.projectiles.push({
      shot: e,
      sprite,
      x: e.origin.x,
      y: e.origin.y,
      vx: e.direction.x * e.projectileSpeed + e.inheritVelocity.x,
      vy: e.direction.y * e.projectileSpeed + e.inheritVelocity.y,
      travelled: 0,
    });
  }

  // ---------------------------------------------------------------------------
  // Primitive effects (public so games can trigger them directly)
  // ---------------------------------------------------------------------------

  glow(p: Vec2, color: number, size: number, life: number): void {
    this.spawn('glow', p.x, p.y, 0, 0, size, size, color, life, { grow: 0.6 });
  }

  ring(p: Vec2, color: number, from: number, to: number, life: number): void {
    this.spawn('ring', p.x, p.y, 0, 0, from, from, color, life, { grow: to / Math.max(from, 1e-3) - 1 });
  }

  beam(from: Vec2, to: Vec2, color: number, width: number, life: number): void {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy);
    const s = this.spawn('beam', from.x, from.y, 0, 0, len, width, color, life, { grow: 0, anchorX: 0 });
    if (s) s.rotation = Math.atan2(dy, dx);
  }

  burst(p: Vec2, color: number, count: number, speed: number, life: number, size: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.35 + Math.random() * 0.65);
      const s = this.spawn('spark', p.x, p.y, Math.cos(a) * v, Math.sin(a) * v, size * 3, size * 0.8, color, life * (0.6 + Math.random() * 0.6), {
        stretch: true,
        drag: 2,
      });
      if (!s) return;
    }
  }

  explosion(p: Vec2, radius: number): void {
    const r = Math.max(2, radius);
    this.glow(p, 0xffffff, r * 1.6, 0.35);
    this.glow(p, EFFECT_COLORS.explosion, r * 3, 0.9);
    this.ring(p, EFFECT_COLORS.explosion, r * 0.4, r * 4, 0.8);
    this.burst(p, EFFECT_COLORS.spark, 30, r * 3, 1.1, r * 0.12);
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = r * (0.2 + Math.random() * 0.7);
      const q = { x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d };
      this.spawn('glow', q.x, q.y, Math.cos(a) * r * 0.4, Math.sin(a) * r * 0.4, r, r, EFFECT_COLORS.explosion, 0.5 + Math.random() * 0.6, {
        grow: 1.2,
        delay: Math.random() * 0.5,
      });
    }
  }

  private startMining(key: string, shipId: string, slotId: string, target: Vec2): void {
    let m = this.mining.get(key);
    if (!m) {
      const beam = new Sprite(effectTexture('beam'));
      beam.anchor.set(0, 0.5);
      beam.tint = EFFECT_COLORS.mining;
      const glow = new Sprite(effectTexture('glow'));
      glow.anchor.set(0.5);
      glow.tint = EFFECT_COLORS.mining;
      this.container.addChild(beam, glow);
      m = { shipId, slotId, target: { ...target }, beam, glow };
      this.mining.set(key, m);
    }
    m.target = { ...target };
  }

  private stopMining(key: string): void {
    const m = this.mining.get(key);
    if (!m) return;
    m.beam.destroy();
    m.glow.destroy();
    this.mining.delete(key);
  }

  // ---------------------------------------------------------------------------

  private acquire(tex: EffectTextureId): Sprite | null {
    if (this.particles.length + this.projectiles.length >= this.maxParticles) {
      this.dropped++;
      return null;
    }
    const s = this.pool.pop() ?? new Sprite();
    s.texture = effectTexture(tex);
    s.visible = true;
    s.rotation = 0;
    s.scale.set(1);
    if (!s.parent) this.container.addChild(s);
    return s;
  }

  private release(s: Sprite): void {
    s.visible = false;
    this.pool.push(s);
  }

  private spawn(
    tex: EffectTextureId,
    x: number,
    y: number,
    vx: number,
    vy: number,
    w: number,
    h: number,
    color: number,
    life: number,
    o: { grow?: number; drag?: number; stretch?: boolean; anchorX?: number; delay?: number } = {},
  ): Sprite | null {
    const s = this.acquire(tex);
    if (!s) return null;
    s.anchor.set(o.anchorX ?? 0.5, 0.5);
    s.tint = color;
    s.position.set(x, y);
    s.width = w;
    s.height = h;
    s.alpha = o.delay ? 0 : 1;
    if (o.stretch) s.rotation = Math.atan2(vy, vx);
    this.particles.push({
      sprite: s,
      vx,
      vy,
      life: life + (o.delay ?? 0),
      maxLife: life,
      alpha: 1,
      grow: o.grow ?? 0,
      drag: o.drag ?? 0,
      baseW: w,
      baseH: h,
      stretch: o.stretch ?? false,
    });
    return s;
  }

  /** Advances all effects; call once per frame with the frame time in seconds. */
  update(dt: number): void {
    this.time += dt;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i] as Particle;
      p.life -= dt;
      if (p.life <= 0) {
        this.release(p.sprite);
        this.particles[i] = this.particles[this.particles.length - 1] as Particle;
        this.particles.pop();
        continue;
      }
      if (p.life > p.maxLife) continue;
      const t = 1 - p.life / p.maxLife;
      const damp = Math.max(0, 1 - p.drag * dt);
      p.vx *= damp;
      p.vy *= damp;
      const s = p.sprite;
      s.position.set(s.position.x + p.vx * dt, s.position.y + p.vy * dt);
      const g = 1 + p.grow * t;
      if (p.stretch) {
        s.width = p.baseW * (1 - t * 0.6);
        s.height = p.baseH;
      } else {
        s.width = p.baseW * g;
        s.height = p.baseH * (p.grow === 0 ? 1 - t * 0.5 : g);
      }
      s.alpha = p.alpha * (1 - t) * (1 - t * 0.3);
    }

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i] as Projectile;
      const from = { x: pr.x, y: pr.y };
      const nx = pr.x + pr.vx * dt;
      const ny = pr.y + pr.vy * dt;
      const to = { x: nx, y: ny };
      pr.travelled += Math.hypot(nx - pr.x, ny - pr.y);
      const hit = this.hitResolver?.(pr.shot, from, to) ?? null;
      const expired = pr.travelled >= pr.shot.range;
      if (hit || expired) {
        if (hit && !hit.silent) {
          const k = SIZE_SCALE[pr.shot.size] ?? 1;
          this.burst(hit.point, pr.sprite.tint, 6, 10 * k, 0.3, 0.3 * k);
        }
        this.release(pr.sprite);
        this.projectiles[i] = this.projectiles[this.projectiles.length - 1] as Projectile;
        this.projectiles.pop();
        continue;
      }
      pr.x = nx;
      pr.y = ny;
      pr.sprite.position.set(nx, ny);
    }

    for (const [key, m] of this.mining) {
      const ship = this.shipOf?.(m.shipId);
      const muzzle = ship?.muzzleOf(m.slotId);
      if (!ship || !muzzle || ship.state.destroyed) {
        this.stopMining(key);
        continue;
      }
      const dx = m.target.x - muzzle.origin.x;
      const dy = m.target.y - muzzle.origin.y;
      const k = SIZE_SCALE[ship.modules.get(m.slotId)?.def.size ?? 'S'] ?? 1;
      const flicker = 0.85 + 0.15 * Math.sin(this.time * 47);
      m.beam.position.set(muzzle.origin.x, muzzle.origin.y);
      m.beam.rotation = Math.atan2(dy, dx);
      m.beam.width = Math.hypot(dx, dy);
      m.beam.height = 0.45 * k * flicker;
      m.glow.position.set(m.target.x, m.target.y);
      m.glow.width = m.glow.height = 2.2 * k * flicker;
    }
  }

  get stats(): EffectStats {
    return { particles: this.particles.length, projectiles: this.projectiles.length, miningBeams: this.mining.size, dropped: this.dropped };
  }

  /** Removes all running effects. */
  clear(): void {
    for (const p of this.particles) this.release(p.sprite);
    for (const p of this.projectiles) this.release(p.sprite);
    this.particles.length = 0;
    this.projectiles.length = 0;
    for (const key of [...this.mining.keys()]) this.stopMining(key);
  }

  destroy(): void {
    this.clear();
    this.container.destroy({ children: true });
    this.pool.length = 0;
  }
}
