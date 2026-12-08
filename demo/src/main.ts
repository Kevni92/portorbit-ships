import { Application, Container } from 'pixi.js';
import { Camera, Starfield } from '../../src/pixi';
import { createResources, type DemoContext, type Section } from './context';
import { CatalogSection } from './sections/catalog';
import { EquipmentSection } from './sections/equipment';
import { FlightSection } from './sections/flight';
import { GeneratorSection } from './sections/generator';
import { ModulesSection } from './sections/modules';
import { PerformanceSection } from './sections/performance';
import { h } from './ui';

declare global {
  interface Window {
    __demo?: Record<string, unknown>;
  }
}

const SECTIONS: Section[] = [
  new CatalogSection(),
  new ModulesSection(),
  new EquipmentSection(),
  new GeneratorSection(),
  new FlightSection(),
  new PerformanceSection(),
];

async function main(): Promise<void> {
  const stageEl = document.getElementById('stage') as HTMLElement;
  const panel = document.getElementById('panel') as HTMLElement;
  const hud = document.getElementById('hud') as HTMLElement;
  const labels = document.getElementById('labels') as HTMLElement;
  const tabs = document.getElementById('tabs') as HTMLElement;

  const app = new Application();
  await app.init({
    resizeTo: stageEl,
    background: 0x05070d,
    antialias: true,
    preference: 'webgl',
    autoDensity: true,
    resolution: Math.min(2, window.devicePixelRatio || 1),
  });
  stageEl.prepend(app.canvas);
  app.canvas.tabIndex = 0;
  (document.getElementById('loading') as HTMLElement).hidden = true;

  const starfield = new Starfield('starforge-demo', app.screen.width, app.screen.height);
  const scene = new Container();
  scene.label = 'scene';
  app.stage.addChild(starfield, scene);

  const camera = new Camera();
  const resources = createResources();
  const keys = new Set<string>();
  const pointer = { x: 0, y: 0, inside: false, buttons: 0 };
  let disposers: (() => void)[] = [];
  let current: Section | null = null;

  const ctx: DemoContext = {
    app,
    scene,
    canvas: app.canvas,
    stageEl,
    panel,
    hud,
    labels,
    camera,
    ...resources,
    shared: { template: null, ship: null },
    keys,
    pointer,
    navigate: (id, params = {}) => show(id, params),
    track: (d) => disposers.push(d),
    listen: (target, type, fn, opts) => {
      target.addEventListener(type, fn as EventListener, opts);
      disposers.push(() => target.removeEventListener(type, fn as EventListener, opts));
    },
  };

  const tabButtons = new Map<string, HTMLButtonElement>();
  for (const s of SECTIONS) {
    const b = h('button', { class: 'tab', role: 'tab', 'data-section': s.id, 'aria-selected': 'false', onclick: () => show(s.id) }, s.title);
    tabButtons.set(s.id, b);
    tabs.append(b);
  }

  function show(id: string, params: Record<string, string> = {}): void {
    const next = SECTIONS.find((s) => s.id === id) ?? (SECTIONS[0] as Section);
    if (current) current.leave();
    for (const d of disposers.reverse()) d();
    disposers = [];
    for (const c of scene.removeChildren()) c.destroy({ children: true });
    panel.replaceChildren();
    hud.replaceChildren();
    labels.replaceChildren();
    keys.clear();
    camera.x = 0;
    camera.y = 0;
    camera.zoom = 1;
    camera.resize(app.screen.width, app.screen.height);
    for (const [sid, b] of tabButtons) b.setAttribute('aria-selected', String(sid === next.id));
    current = next;
    next.enter(ctx, params);
    if (location.hash.slice(1) !== next.id) history.replaceState(null, '', `#${next.id}`);
    demoApi['section'] = next.api?.() ?? {};
    demoApi['current'] = next.id;
  }

  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
    keys.add(e.code);
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());
  app.canvas.addEventListener('pointermove', (e) => {
    const r = app.canvas.getBoundingClientRect();
    pointer.x = e.clientX - r.left;
    pointer.y = e.clientY - r.top;
    pointer.inside = true;
  });
  app.canvas.addEventListener('pointerleave', () => (pointer.inside = false));
  app.canvas.addEventListener('pointerdown', (e) => {
    pointer.buttons = e.buttons;
    app.canvas.focus();
  });
  app.canvas.addEventListener('pointerup', (e) => (pointer.buttons = e.buttons));
  app.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  let fps = 60;
  let frames = 0;
  app.ticker.add((t) => {
    const dt = Math.min(0.1, t.deltaMS / 1000);
    fps = fps * 0.95 + (1000 / Math.max(1, t.deltaMS)) * 0.05;
    frames++;
    camera.resize(app.screen.width, app.screen.height);
    starfield.resize(app.screen.width, app.screen.height);
    current?.frame(dt);
    starfield.update(camera);
  });

  const demoApi: Record<string, unknown> = {
    ready: true,
    sections: SECTIONS.map((s) => ({ id: s.id, title: s.title })),
    show: (id: string, params?: Record<string, string>) => show(id, params),
    catalogIds: () => resources.catalog.map((t) => t.id),
    fps: () => fps,
    frames: () => frames,
    renderer: () => app.renderer.name,
  };
  window.__demo = demoApi;

  const initial = location.hash.slice(1);
  show(SECTIONS.some((s) => s.id === initial) ? initial : 'katalog');
}

main().catch((e: unknown) => {
  console.error(e);
  const loading = document.getElementById('loading');
  if (loading) {
    loading.hidden = false;
    loading.textContent = `Fehler beim Start: ${(e as Error).message}`;
  }
});
