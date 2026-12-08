import type { Application, Container } from 'pixi.js';
import {
  ComponentLibrary,
  createDefaultModuleRegistry,
  DESIGN_FAMILIES,
  manualTemplates,
  type ModuleRegistry,
  ROLE_INFO,
  SHIP_ROLES,
  ShipGenerator,
  type ShipInstanceData,
  type ShipStats,
  type ShipTemplate,
  SIZE_INFO,
} from '../../src/core';
import { Camera, GeometryCache } from '../../src/pixi';
import { fmt } from './ui';

export interface Section {
  readonly id: string;
  readonly title: string;
  /** Builds the panel and the scene. */
  enter(ctx: DemoContext, params: Record<string, string>): void;
  frame(dt: number): void;
  leave(): void;
  /** Automation hooks exposed on `window.__demo.section`. */
  api?(): Record<string, unknown>;
}

/** Resources shared by all demo sections. */
export interface DemoContext {
  app: Application;
  /** Container for the scene of the active section. */
  scene: Container;
  canvas: HTMLCanvasElement;
  stageEl: HTMLElement;
  panel: HTMLElement;
  hud: HTMLElement;
  labels: HTMLElement;
  camera: Camera;
  library: ComponentLibrary;
  registry: ModuleRegistry;
  generator: ShipGenerator;
  cache: GeometryCache;
  catalog: ShipTemplate[];
  /** Ship handed over between sections (Ausrüstung -> Testflug). */
  shared: { template: ShipTemplate | null; ship: ShipInstanceData | null };
  keys: Set<string>;
  pointer: { x: number; y: number; inside: boolean; buttons: number };
  navigate(section: string, params?: Record<string, string>): void;
  /** Registers a cleanup function that runs when the section is left. */
  track(dispose: () => void): void;
  listen<K extends keyof HTMLElementEventMap>(target: HTMLElement | Window, type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions): void;
}

export function createResources(): Pick<DemoContext, 'library' | 'registry' | 'generator' | 'cache' | 'catalog'> {
  const library = new ComponentLibrary();
  const registry = createDefaultModuleRegistry();
  const generator = new ShipGenerator(library, registry);
  const cache = new GeometryCache();
  return { library, registry, generator, cache, catalog: buildCatalog(generator) };
}

/** Three handcrafted ships plus two procedural ships per role (27 in total). */
export function buildCatalog(generator: ShipGenerator): ShipTemplate[] {
  const list = manualTemplates(generator.library, generator.registry);
  for (const role of SHIP_ROLES) {
    const sizes = ROLE_INFO[role].typicalSizes;
    list.push(generator.generate({ seed: `katalog-${role}-a`, role, size: sizes[0] }));
    list.push(generator.generate({ seed: `katalog-${role}-b`, role, size: sizes[sizes.length - 1] }));
  }
  return list;
}

/** Mouse wheel zoom around the cursor and drag panning for a camera. */
export function enablePanZoom(
  ctx: DemoContext,
  opts: { minZoom?: number; maxZoom?: number; button?: number; onClick?: (wx: number, wy: number, e: PointerEvent) => void } = {},
): void {
  const cam = ctx.camera;
  const minZoom = opts.minZoom ?? 0.02;
  const maxZoom = opts.maxZoom ?? 60;
  let drag: { x: number; y: number; cx: number; cy: number; moved: boolean } | null = null;
  ctx.listen(ctx.canvas, 'wheel', (e) => {
    e.preventDefault();
    const r = ctx.canvas.getBoundingClientRect();
    const sx = e.clientX - r.left;
    const sy = e.clientY - r.top;
    const before = cam.screenToWorld(sx, sy);
    cam.zoom = Math.min(maxZoom, Math.max(minZoom, cam.zoom * Math.exp(-e.deltaY * 0.0015)));
    const after = cam.screenToWorld(sx, sy);
    cam.x += before.x - after.x;
    cam.y += before.y - after.y;
  }, { passive: false });
  ctx.listen(ctx.canvas, 'pointerdown', (e) => {
    if (e.button !== (opts.button ?? 0)) return;
    drag = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, moved: false };
    ctx.canvas.setPointerCapture(e.pointerId);
  });
  ctx.listen(ctx.canvas, 'pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    if (drag.moved) {
      cam.x = drag.cx - dx / cam.zoom;
      cam.y = drag.cy - dy / cam.zoom;
    }
  });
  ctx.listen(ctx.canvas, 'pointerup', (e) => {
    if (!drag) return;
    const wasClick = !drag.moved;
    drag = null;
    if (wasClick && opts.onClick) {
      const r = ctx.canvas.getBoundingClientRect();
      const w = cam.screenToWorld(e.clientX - r.left, e.clientY - r.top);
      opts.onClick(w.x, w.y, e);
    }
  });
}

/** Pointer position in world coordinates. */
export function pointerWorld(ctx: DemoContext): { x: number; y: number } {
  return ctx.camera.screenToWorld(ctx.pointer.x, ctx.pointer.y);
}

export function templateSubtitle(t: ShipTemplate): string {
  const d = t.definition;
  return `${ROLE_INFO[d.role].label} · ${SIZE_INFO[d.sizeClass].label} · ${fmt(d.dimensions.length)} m`;
}

export function familyName(t: ShipTemplate): string {
  return DESIGN_FAMILIES[t.definition.manufacturer].name;
}

/** Common stat rows used by several sections. */
export function statRows(s: ShipStats): [string, string, keyof ShipStats, boolean][] {
  return [
    ['Masse', `${fmt(s.mass)} t`, 'mass', false],
    ['Hülle', fmt(s.maxHull), 'maxHull', true],
    ['Panzerung', `${fmt(s.armorRating * 100)} %`, 'armorRating', true],
    ['Schild', fmt(s.maxShield), 'maxShield', true],
    ['Schildregeneration', `${fmt(s.shieldRegen, 1)} /s`, 'shieldRegen', true],
    ['Energieerzeugung', `${fmt(s.energyProduction, 1)} MW`, 'energyProduction', true],
    ['Energiebedarf (max.)', `${fmt(s.energyDemand, 1)} MW`, 'energyDemand', false],
    ['Energiespeicher', `${fmt(s.energyCapacity)} MJ`, 'energyCapacity', true],
    ['Schub', `${fmt(s.thrust)} kN`, 'thrust', true],
    ['Beschleunigung', `${fmt(s.acceleration, 1)} m/s²`, 'acceleration', true],
    ['Höchstgeschwindigkeit', `${fmt(s.maxSpeed)} m/s`, 'maxSpeed', true],
    ['Drehrate', `${fmt((s.turnRate * 180) / Math.PI)} °/s`, 'turnRate', true],
    ['Treibstoff', fmt(s.fuelCapacity), 'fuelCapacity', true],
    ['Frachtraum', `${fmt(s.cargoCapacity)} m³`, 'cargoCapacity', true],
    ['Sprungreichweite', `${fmt(s.hyperRange, 1)} Lj`, 'hyperRange', true],
    ['Sensorreichweite', `${fmt(s.sensorRange)} m`, 'sensorRange', true],
    ['Reparatur', `${fmt(s.repairRate, 1)} /s`, 'repairRate', true],
    ['Preis', `${fmt(s.price)} Cr`, 'price', false],
  ];
}

export function downloadText(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
