import { Container, Graphics, type Renderer, Sprite, type Texture } from 'pixi.js';
import type { ComponentLibrary } from '../core/components/ComponentLibrary';
import type { ComponentPlacement } from '../core/model/component';
import type { ModuleInstanceData } from '../core/model/module';
import type { Palette } from '../core/model/palette';
import type { ModuleSlot, ShipDefinition, ShipRuntimeState } from '../core/model/ship';
import { type DetailLevel, GeometryCache } from './GeometryCache';
import { effectTexture } from './textures';

export type ShipLod = 'vector' | 'baked' | 'icon';

/** Everything needed to draw a ship; the controller provides this via `getVisualPlacements`. */
export interface ShipViewSource {
  id: string;
  definition: ShipDefinition;
  placements: ComponentPlacement[];
  palette: Palette;
}

export interface ShipViewOptions {
  library: ComponentLibrary;
  cache?: GeometryCache;
  detail?: DetailLevel;
}

interface SlotNode {
  placement: ComponentPlacement;
  node: Container;
  head?: Graphics;
}

interface Flame {
  sprite: Sprite;
  slotId: string;
  kind: 'engine' | 'thruster';
  length: number;
  width: number;
  seed: number;
}

const SHIELD_COLOR = 0x6ccfff;

/**
 * Pixi representation of one ship. Static parts share cached GraphicsContexts; turret
 * heads, sensors, engine flames and the shield bubble are animated from the runtime
 * state. Supports three levels of detail: vector graphics, a baked texture and an icon.
 */
export class ShipView extends Container {
  readonly shipId: string;
  /** Vector parts in ship local meters. */
  readonly parts = new Container();
  /** Free overlay for tools (slot markers, selection), drawn above the ship. */
  readonly overlay = new Graphics();
  lod: ShipLod = 'vector';
  /** Bounding radius in meters around the ship origin. */
  radius = 1;

  private source: ShipViewSource;
  private readonly opts: Required<Omit<ShipViewOptions, 'detail'>> & { detail: DetailLevel };
  private readonly flameLayer = new Container();
  private readonly shield = new Graphics();
  private readonly shieldHits = new Container();
  private readonly icon = new Graphics();
  private baked: Sprite | null = null;
  private bakedResolution = 0;
  private bakeDirty = true;
  private slots = new Map<string, SlotNode>();
  private flames: Flame[] = [];
  private shieldAlpha = 0;
  private time = 0;
  private destroyedLook = false;

  constructor(source: ShipViewSource, opts: ShipViewOptions) {
    super();
    this.shipId = source.id;
    this.source = source;
    this.opts = { library: opts.library, cache: opts.cache ?? new GeometryCache(), detail: opts.detail ?? 'high' };
    this.label = `ship:${source.id}`;
    this.flameLayer.blendMode = 'add';
    this.shieldHits.blendMode = 'add';
    this.shield.alpha = 0;
    this.icon.visible = false;
    this.addChild(this.flameLayer, this.parts, this.icon, this.shield, this.shieldHits, this.overlay);
    this.build();
  }

  get definition(): ShipDefinition {
    return this.source.definition;
  }

  get palette(): Palette {
    return this.source.palette;
  }

  /** Replaces placements and/or palette (after equipment changes) and rebuilds the graphics. */
  setSource(source: Partial<Omit<ShipViewSource, 'id'>>): void {
    this.source = { ...this.source, ...source };
    this.build();
  }

  private build(): void {
    for (const c of this.parts.removeChildren()) c.destroy({ children: true });
    for (const f of this.flames) f.sprite.destroy();
    this.flames = [];
    this.slots.clear();
    const { library, cache, detail } = this.opts;
    const palette = this.source.palette;
    for (const p of this.source.placements) {
      const geo = library.get(p.family, p.size, p.params);
      const node = new Container();
      node.position.set(p.x, p.y);
      node.rotation = p.rotation;
      if (p.mirrorY) node.scale.y = -1;
      node.addChild(new Graphics(cache.get(geo, palette, 'base', detail)));
      let head: Graphics | undefined;
      if (geo.head) {
        head = new Graphics(cache.get(geo, palette, 'head', detail));
        head.position.set(geo.head.pivot.x, geo.head.pivot.y);
        node.addChild(head);
      } else if (p.family === 'sensor') {
        // The sensor dish rotates as a whole around its mount.
        head = node.children[0] as Graphics;
      }
      this.parts.addChild(node);
      if (p.slotId) this.slots.set(p.slotId, { placement: p, node, ...(head ? { head } : {}) });
      if ((p.family === 'engine' || p.family === 'thruster') && p.slotId) {
        for (const a of geo.anchors) {
          if (a.kind !== 'exhaust') continue;
          const my = p.mirrorY ? -1 : 1;
          const c = Math.cos(p.rotation);
          const s = Math.sin(p.rotation);
          const lx = a.x;
          const ly = a.y * my;
          const sprite = new Sprite(effectTexture('flame'));
          sprite.anchor.set(0.02, 0.5);
          sprite.position.set(p.x + lx * c - ly * s, p.y + lx * s + ly * c);
          sprite.rotation = p.rotation + a.angle * my;
          sprite.tint = palette.colors.engine;
          sprite.visible = false;
          this.flameLayer.addChild(sprite);
          const width = (a.halfWidth ?? 0.5) * 2;
          this.flames.push({ sprite, slotId: p.slotId, kind: p.family, width, length: width, seed: this.flames.length * 1.7 });
        }
      }
    }
    const e = this.source.definition.visual.shield;
    this.shield.clear();
    this.shield.ellipse(e.cx, e.cy, e.rx, e.ry).fill({ color: SHIELD_COLOR, alpha: 0.08 });
    this.shield.ellipse(e.cx, e.cy, e.rx, e.ry).stroke({ color: SHIELD_COLOR, width: Math.max(0.15, e.ry * 0.03), alpha: 0.8 });
    const b = this.source.definition.visual.bounds;
    this.radius = Math.max(Math.hypot(b.minX, b.minY), Math.hypot(b.maxX, b.maxY), Math.hypot(e.cx + e.rx, e.ry)) * 1.05;
    const L = this.source.definition.dimensions.length;
    this.icon.clear();
    this.icon.poly([1, 0, -0.7, -0.6, -0.45, 0, -0.7, 0.6], true).fill({ color: palette.colors.hull });
    this.icon.poly([1, 0, -0.7, -0.6, -0.45, 0, -0.7, 0.6], true).stroke({ color: palette.colors.accent, width: 0.12 });
    this.icon.scale.set(L / 2);
    this.bakeDirty = true;
    this.destroyedLook = false;
  }

  /** Updates transform and animated parts from the runtime state. */
  sync(state: ShipRuntimeState, modules?: Iterable<ModuleInstanceData>, dt = 1 / 60): void {
    this.time += dt;
    this.position.set(state.position.x, state.position.y);
    this.rotation = state.angle;
    if (this.lod === 'vector') {
      for (const [slotId, s] of this.slots) {
        if (!s.head) continue;
        const aim = state.modules[slotId]?.aim;
        if (aim !== undefined) s.head.rotation = aim;
      }
    }
    if (modules) {
      for (const m of modules) {
        const s = this.slots.get(m.slotId);
        if (s) s.node.tint = m.condition <= 0 ? 0x4a4a4a : m.condition < 0.5 ? 0xc8a890 : 0xffffff;
      }
    }
    const showFlames = this.lod !== 'icon' && !state.destroyed;
    for (const f of this.flames) {
      const rt = state.modules[f.slotId];
      let out = 0;
      if (showFlames && rt?.powered) {
        out = f.kind === 'engine' ? 0.12 + state.propulsion.main * 0.88 : state.propulsion.thrusters[f.slotId] ?? 0;
      }
      f.sprite.visible = out > 0.01;
      if (!f.sprite.visible) continue;
      const flicker = 0.9 + 0.1 * Math.sin(this.time * 41 + f.seed) * Math.sin(this.time * 23 + f.seed * 3);
      const len = f.kind === 'engine' ? f.width * (0.8 + 5.2 * out) : f.width * (0.6 + 3 * out);
      f.sprite.width = len * flicker;
      f.sprite.height = f.width * (f.kind === 'engine' ? 1.25 : 1.1);
      f.sprite.alpha = Math.min(1, 0.45 + out * 0.6);
    }
    if (state.destroyed !== this.destroyedLook) {
      this.destroyedLook = state.destroyed;
      this.parts.tint = state.destroyed ? 0x3a3330 : 0xffffff;
      this.bakeDirty = true;
    }
    this.updateShield(dt);
  }

  /** Visual shield reaction; `strength` 0..1. */
  flashShield(localPoint: { x: number; y: number }, strength = 1): void {
    this.shieldAlpha = Math.min(0.9, this.shieldAlpha + 0.35 + 0.4 * strength);
    const e = this.source.definition.visual.shield;
    const glow = new Sprite(effectTexture('glow'));
    glow.anchor.set(0.5);
    glow.tint = SHIELD_COLOR;
    glow.position.set(localPoint.x, localPoint.y);
    const r = Math.max(e.ry * 0.9, e.rx * 0.35);
    glow.width = r;
    glow.height = r;
    glow.alpha = 0.9;
    this.shieldHits.addChild(glow);
  }

  private updateShield(dt: number): void {
    this.shieldAlpha = Math.max(0, this.shieldAlpha - dt * 1.8);
    this.shield.alpha = this.shieldAlpha;
    this.shield.visible = this.shieldAlpha > 0.01;
    for (const c of [...this.shieldHits.children]) {
      c.alpha -= dt * 2.2;
      c.scale.set(c.scale.x * (1 + dt * 1.5));
      if (c.alpha <= 0) c.destroy();
    }
  }

  /**
   * Switches the level of detail. Baked mode renders the vector parts into a texture
   * whose resolution follows the zoom in power of two steps.
   */
  setLod(lod: ShipLod, zoom: number, renderer?: Renderer): void {
    if (lod === 'baked' && !renderer) lod = 'vector';
    if (lod === 'baked' && renderer) {
      const L = this.source.definition.dimensions.length;
      const want = Math.min(2 ** Math.ceil(Math.log2(Math.max(zoom * 1.5, 1 / 64))), 2048 / Math.max(1, L));
      if (this.bakeDirty || !this.baked || want > this.bakedResolution * 1.01 || want < this.bakedResolution / 4) this.bake(renderer, want);
    }
    this.lod = lod;
    this.parts.visible = lod === 'vector';
    if (this.baked) this.baked.visible = lod === 'baked';
    this.icon.visible = lod === 'icon';
    if (lod === 'icon') {
      const L = this.source.definition.dimensions.length;
      this.icon.scale.set(Math.max(L / 2, 5 / Math.max(zoom, 1e-6)));
    }
    this.flameLayer.visible = lod !== 'icon';
  }

  private bake(renderer: Renderer, resolution: number): void {
    const wasVisible = this.parts.visible;
    this.parts.visible = true;
    const bounds = this.parts.getLocalBounds();
    const texture: Texture = renderer.generateTexture({ target: this.parts, resolution, antialias: true });
    this.parts.visible = wasVisible;
    if (this.baked) {
      this.baked.texture.destroy(true);
      this.baked.texture = texture;
    } else {
      this.baked = new Sprite(texture);
      this.addChildAt(this.baked, this.getChildIndex(this.parts) + 1);
    }
    this.baked.position.set(bounds.x, bounds.y);
    this.baked.tint = this.parts.tint;
    this.bakedResolution = resolution;
    this.bakeDirty = false;
  }

  /** Marks the baked texture as outdated (e.g. after a damage state change). */
  invalidateBake(): void {
    this.bakeDirty = true;
  }

  /** Draws markers for module slots into the overlay (used by equipment tools). */
  showSlots(slots: readonly ModuleSlot[], opts: { selected?: string | null; hovered?: string | null; filter?: (s: ModuleSlot) => boolean } = {}): void {
    const g = this.overlay;
    g.clear();
    for (const s of slots) {
      if (!s.external || (opts.filter && !opts.filter(s))) continue;
      const sel = s.id === opts.selected;
      const hov = s.id === opts.hovered;
      const r = Math.max(0.6, ({ S: 0.9, M: 2.1, L: 5, H: 12 } as const)[s.size]);
      g.circle(s.x, s.y, r).stroke({ color: sel ? 0xffd24a : hov ? 0xffffff : 0x58d0ff, width: r * (sel ? 0.22 : 0.12), alpha: sel || hov ? 1 : 0.75 });
      if (sel) g.circle(s.x, s.y, r * 1.35).stroke({ color: 0xffd24a, width: r * 0.08, alpha: 0.6 });
    }
  }

  /** Local position of a slot node for UI anchoring. */
  slotPosition(slotId: string): { x: number; y: number } | null {
    const s = this.slots.get(slotId);
    return s ? { x: s.placement.x, y: s.placement.y } : null;
  }

  override destroy(): void {
    this.baked?.texture.destroy(true);
    // Shared cache contexts must survive, so only these self-owned graphics are destroyed with their context.
    for (const g of [this.overlay, this.shield, this.icon]) g.destroy();
    super.destroy({ children: true });
  }
}
