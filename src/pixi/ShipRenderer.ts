import { Container, type Renderer } from 'pixi.js';
import type { ComponentLibrary } from '../core/components/ComponentLibrary';
import type { ShipController } from '../core/controller/ShipController';
import type { ComponentPlacement } from '../core/model/component';
import type { Palette } from '../core/model/palette';
import type { ShipDefinition } from '../core/model/ship';
import type { Camera } from './Camera';
import { type DetailLevel, GeometryCache } from './GeometryCache';
import { type ShipLod, ShipView } from './ShipView';

export interface LodThresholds {
  /** Below this on-screen ship length (px) an icon is drawn. */
  iconPx: number;
  /** Below this on-screen ship length (px) a baked texture is used. */
  bakePx: number;
}

export interface ShipRendererOptions {
  library: ComponentLibrary;
  renderer?: Renderer;
  cache?: GeometryCache;
  lod?: Partial<LodThresholds>;
  /** Forces a level of detail for all ships (e.g. for comparisons). */
  forceLod?: ShipLod | null;
  culling?: boolean;
  detail?: DetailLevel;
}

export interface StaticShip {
  id: string;
  definition: ShipDefinition;
  placements: ComponentPlacement[];
  palette: Palette;
  x?: number;
  y?: number;
  angle?: number;
}

export interface RenderStats {
  total: number;
  visible: number;
  culled: number;
  vector: number;
  baked: number;
  icon: number;
  cachedGeometries: number;
}

interface Entry {
  view: ShipView;
  controller?: ShipController;
  unsubscribe?: () => void;
  rebuild: boolean;
}

/**
 * Manages ship views inside a world container: synchronization with controllers,
 * rebuild after equipment changes, level of detail and view culling.
 */
export class ShipRenderer {
  readonly world = new Container();
  readonly shipLayer = new Container();
  /** Layer above the ships; the effects system adds its containers here. */
  readonly effectLayer = new Container();
  readonly cache: GeometryCache;
  readonly lod: LodThresholds;
  forceLod: ShipLod | null;
  culling: boolean;
  renderer: Renderer | undefined;

  private readonly library: ComponentLibrary;
  private readonly detail: DetailLevel;
  private readonly ownsCache: boolean;
  private readonly entries = new Map<string, Entry>();
  private lastStats: RenderStats = { total: 0, visible: 0, culled: 0, vector: 0, baked: 0, icon: 0, cachedGeometries: 0 };

  constructor(opts: ShipRendererOptions) {
    this.library = opts.library;
    this.renderer = opts.renderer;
    this.ownsCache = !opts.cache;
    this.cache = opts.cache ?? new GeometryCache();
    this.lod = { iconPx: opts.lod?.iconPx ?? 10, bakePx: opts.lod?.bakePx ?? 160 };
    this.forceLod = opts.forceLod ?? null;
    this.culling = opts.culling ?? true;
    this.detail = opts.detail ?? 'high';
    this.world.label = 'world';
    this.shipLayer.label = 'ships';
    this.effectLayer.label = 'effects';
    this.world.addChild(this.shipLayer, this.effectLayer);
  }

  /** Adds a simulated ship. The view follows equipment changes automatically. */
  add(controller: ShipController): ShipView {
    this.remove(controller.id);
    const view = new ShipView(
      { id: controller.id, definition: controller.definition, placements: controller.getVisualPlacements(), palette: controller.palette },
      { library: this.library, cache: this.cache, detail: this.detail },
    );
    const entry: Entry = { view, controller, rebuild: false };
    const offEquip = controller.events.on('equipmentChanged', (e) => {
      if (e.shipId === controller.id) entry.rebuild = true;
    });
    const offDamage = controller.events.on('moduleDamaged', (e) => {
      if (e.shipId === controller.id) view.invalidateBake();
    });
    entry.unsubscribe = () => {
      offEquip();
      offDamage();
    };
    this.entries.set(controller.id, entry);
    this.shipLayer.addChild(view);
    view.sync(controller.state, controller.moduleList(), 0);
    return view;
  }

  /** Adds a non-simulated ship (catalogs, previews). */
  addStatic(ship: StaticShip): ShipView {
    this.remove(ship.id);
    const view = new ShipView(ship, { library: this.library, cache: this.cache, detail: this.detail });
    view.position.set(ship.x ?? 0, ship.y ?? 0);
    view.rotation = ship.angle ?? 0;
    this.entries.set(ship.id, { view, rebuild: false });
    this.shipLayer.addChild(view);
    return view;
  }

  get(id: string): ShipView | undefined {
    return this.entries.get(id)?.view;
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  ids(): string[] {
    return [...this.entries.keys()];
  }

  /** Requests a rebuild of the view (e.g. after a palette change). */
  refresh(id: string): void {
    const e = this.entries.get(id);
    if (e) e.rebuild = true;
  }

  remove(id: string): void {
    const e = this.entries.get(id);
    if (!e) return;
    e.unsubscribe?.();
    e.view.destroy();
    this.entries.delete(id);
  }

  clear(): void {
    for (const id of [...this.entries.keys()]) this.remove(id);
  }

  /** Synchronizes all views, applies the camera, LOD and culling. Call once per frame. */
  update(camera: Camera, dt: number): RenderStats {
    camera.apply(this.world);
    const rect = camera.viewRect();
    const stats: RenderStats = { total: 0, visible: 0, culled: 0, vector: 0, baked: 0, icon: 0, cachedGeometries: this.cache.size };
    for (const e of this.entries.values()) {
      stats.total++;
      const v = e.view;
      if (e.rebuild && e.controller) {
        e.rebuild = false;
        v.setSource({ placements: e.controller.getVisualPlacements(), palette: e.controller.palette });
      }
      if (e.controller) {
        v.position.set(e.controller.state.position.x, e.controller.state.position.y);
      }
      const x = v.position.x;
      const y = v.position.y;
      const r = v.radius;
      const inView = !this.culling || (x + r >= rect.minX && x - r <= rect.maxX && y + r >= rect.minY && y - r <= rect.maxY);
      v.visible = inView;
      if (!inView) {
        stats.culled++;
        continue;
      }
      stats.visible++;
      const px = v.definition.dimensions.length * camera.zoom;
      const lod: ShipLod = this.forceLod ?? (px < this.lod.iconPx ? 'icon' : px < this.lod.bakePx ? 'baked' : 'vector');
      v.setLod(lod, camera.zoom, this.renderer);
      if (e.controller) v.sync(e.controller.state, e.controller.moduleList(), dt);
      stats[v.lod]++;
    }
    this.lastStats = stats;
    return stats;
  }

  get stats(): RenderStats {
    return this.lastStats;
  }

  destroy(): void {
    this.clear();
    this.world.destroy({ children: true });
    if (this.ownsCache) this.cache.clear();
  }
}
