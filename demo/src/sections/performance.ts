import { EventBus, Rng, ShipController, type ShipEventMap, type ShipTemplate, type Vec2 } from '../../../src/core';
import { EffectsSystem, type EffectStats, type RenderStats, ShipRenderer } from '../../../src/pixi';
import { type DemoContext, enablePanZoom, type Section } from '../context';
import { checkbox, fmt, h, statsTable } from '../ui';

interface Agent {
  ship: ShipController;
  waypoint: Vec2;
  think: number;
}

interface PerfStats {
  ships: number;
  fps: number;
  simMs: number;
  renderMs: number;
  render: RenderStats;
  effects: EffectStats;
}

const MAX_SHIPS = 2000;

/** Stress test: many simulated ships with LOD, culling and pooled effects. */
export class PerformanceSection implements Section {
  readonly id = 'performance';
  readonly title = 'Performance';
  private ctx!: DemoContext;
  private renderer!: ShipRenderer;
  private effects!: EffectsSystem;
  private bus!: EventBus<ShipEventMap>;
  private agents: Agent[] = [];
  private rng = new Rng('performance');
  private pool: ShipTemplate[] = [];
  private counter = 0;
  private simulate = true;
  private effectsOn = true;
  private fps = 60;
  private fpsFrames = 0;
  private fpsWindowStart = performance.now();
  private simMs = 0;
  private renderMs = 0;
  private statsTimer = 0;
  private statsEl!: HTMLElement;
  private countLabel!: HTMLElement;
  private slider!: HTMLInputElement;
  private worldRadius = 1000;

  enter(ctx: DemoContext, params: Record<string, string>): void {
    this.ctx = ctx;
    this.agents = [];
    this.counter = 0;
    this.rng = new Rng('performance');
    this.simulate = true;
    this.effectsOn = true;
    this.bus = new EventBus<ShipEventMap>();
    this.renderer = new ShipRenderer({ library: ctx.library, renderer: ctx.app.renderer, cache: ctx.cache });
    this.effects = new EffectsSystem({ viewOf: (id) => this.renderer.get(id), maxParticles: 2500 });
    this.renderer.effectLayer.addChild(this.effects.container);
    ctx.scene.addChild(this.renderer.world);
    ctx.track(this.effects.attach(this.bus));
    this.pool = ctx.catalog.filter((t) => t.definition.sizeClass !== 'H');
    if (!this.pool.length) this.pool = ctx.catalog;

    const initial = Math.max(0, Math.min(MAX_SHIPS, Number(params['count'] ?? 300) || 0));
    this.countLabel = h('strong', { 'data-testid': 'perf-count' }, String(initial));
    this.slider = h('input', { type: 'range', min: '0', max: String(MAX_SHIPS), step: '10', value: String(initial), 'data-testid': 'perf-slider' });
    this.slider.addEventListener('input', () => (this.countLabel.textContent = this.slider.value));
    this.slider.addEventListener('change', () => this.setCount(Number(this.slider.value)));
    this.statsEl = h('div', { 'data-testid': 'perf-stats' });
    ctx.panel.append(
      h('h2', {}, 'Performance'),
      h('p', {}, 'Viele simulierte Schiffe gleichzeitig. Kleine Schiffe auf dem Bildschirm werden als gecachte Textur oder Symbol gezeichnet (LOD), Schiffe außerhalb des Sichtfelds werden übersprungen (Culling).'),
      h('label', { class: 'field' }, h('span', {}, 'Anzahl Schiffe: ', this.countLabel), this.slider),
      h(
        'div',
        { class: 'row' },
        ...[50, 300, 1000, 2000].map((n) => h('button', { class: 'btn small', onclick: () => this.setCount(n) }, String(n))),
      ),
      checkbox('Simulation', this.simulate, (v) => (this.simulate = v), { 'data-testid': 'perf-sim' }),
      checkbox('Detailstufen (LOD)', true, (v) => (this.renderer.forceLod = v ? null : 'vector'), { 'data-testid': 'perf-lod' }),
      checkbox('Culling', true, (v) => (this.renderer.culling = v), { 'data-testid': 'perf-culling' }),
      checkbox('Waffeneffekte', this.effectsOn, (v) => {
        this.effectsOn = v;
        if (!v) this.effects.clear();
      }, { 'data-testid': 'perf-effects' }),
      h('h3', {}, 'Messwerte'),
      this.statsEl,
      h('p', { class: 'meta' }, 'Mausrad zoomt, Ziehen verschiebt die Ansicht. Beim Herauszoomen wechseln die Schiffe von Vektor über Textur zu Symbol.'),
    );
    enablePanZoom(ctx, { minZoom: 0.01, maxZoom: 40 });
    this.setCount(initial);
    this.fitCamera();
  }

  private fitCamera(): void {
    const cam = this.ctx.camera;
    cam.x = 0;
    cam.y = 0;
    cam.fit(this.worldRadius * 2, this.worldRadius * 2, 0.95);
  }

  private randomPoint(): Vec2 {
    const a = this.rng.range(0, Math.PI * 2);
    const r = Math.sqrt(this.rng.next()) * this.worldRadius;
    return { x: Math.cos(a) * r, y: Math.sin(a) * r };
  }

  setCount(n: number): number {
    const count = Math.max(0, Math.min(MAX_SHIPS, Math.round(n)));
    this.worldRadius = 500 + 110 * Math.sqrt(Math.max(count, 1));
    while (this.agents.length > count) {
      const a = this.agents.pop() as Agent;
      this.renderer.remove(a.ship.id);
      a.ship.dispose();
    }
    while (this.agents.length < count) {
      const t = this.pool[this.rng.int(0, this.pool.length - 1)] as ShipTemplate;
      const ship = ShipController.fromTemplate(t, {
        registry: this.ctx.registry,
        library: this.ctx.library,
        events: this.bus,
        id: `perf-${++this.counter}`,
        position: this.randomPoint(),
        angle: this.rng.range(-Math.PI, Math.PI),
      });
      this.renderer.add(ship);
      this.agents.push({ ship, waypoint: this.randomPoint(), think: this.rng.range(0, 0.5) });
    }
    this.slider.value = String(count);
    this.countLabel.textContent = String(count);
    return count;
  }

  frame(dt: number): void {
    const now = performance.now();
    this.fpsFrames++;
    if (now - this.fpsWindowStart >= 500) {
      this.fps = (this.fpsFrames * 1000) / (now - this.fpsWindowStart);
      this.fpsFrames = 0;
      this.fpsWindowStart = now;
    }
    const t0 = now;
    if (this.simulate) {
      for (const a of this.agents) {
        const s = a.ship;
        a.think -= dt;
        if (a.think <= 0) {
          a.think = 0.5;
          const pos = s.state.position;
          if (Math.hypot(a.waypoint.x - pos.x, a.waypoint.y - pos.y) < 80) a.waypoint = this.randomPoint();
          s.setTargetHeading(Math.atan2(a.waypoint.y - pos.y, a.waypoint.x - pos.x));
          s.setThrottle(0.55);
        }
        s.update(dt);
      }
      if (this.effectsOn && this.agents.length) {
        const shots = Math.min(12, Math.ceil(this.agents.length / 120));
        for (let i = 0; i < shots; i++) {
          const a = this.agents[this.rng.int(0, this.agents.length - 1)] as Agent;
          const b = this.agents[this.rng.int(0, this.agents.length - 1)] as Agent;
          if (a !== b) a.ship.fireGroup(1, b.ship.state.position);
        }
      }
    }
    const t1 = performance.now();
    if (this.effectsOn) this.effects.update(dt);
    this.renderer.update(this.ctx.camera, dt);
    const t2 = performance.now();
    this.simMs = this.simMs * 0.9 + (t1 - t0) * 0.1;
    this.renderMs = this.renderMs * 0.9 + (t2 - t1) * 0.1;
    this.statsTimer -= dt;
    if (this.statsTimer <= 0) {
      this.statsTimer = 0.25;
      this.renderStats();
    }
  }

  stats(): PerfStats {
    return { ships: this.agents.length, fps: this.fps, simMs: this.simMs, renderMs: this.renderMs, render: { ...this.renderer.stats }, effects: { ...this.effects.stats } };
  }

  private renderStats(): void {
    const s = this.stats();
    const r = s.render;
    const e = s.effects;
    this.statsEl.replaceChildren(
      statsTable([
        ['Bilder pro Sekunde', fmt(s.fps)],
        ['Simulation', `${fmt(s.simMs, 2)} ms`],
        ['Rendering-Vorbereitung', `${fmt(s.renderMs, 2)} ms`],
        ['Schiffe gesamt', fmt(r.total)],
        ['Sichtbar / ausgeblendet', `${fmt(r.visible)} / ${fmt(r.culled)}`],
        ['Vektor / Textur / Symbol', `${fmt(r.vector)} / ${fmt(r.baked)} / ${fmt(r.icon)}`],
        ['Gecachte Geometrien', fmt(r.cachedGeometries)],
        ['Partikel / Projektile', `${fmt(e.particles)} / ${fmt(e.projectiles)}`],
        ['Verworfene Partikel', fmt(e.dropped)],
        ['Zoom', `${fmt(this.ctx.camera.zoom, 3)} px/m`],
      ]),
    );
  }

  leave(): void {
    this.effects.destroy();
    this.renderer.destroy();
    for (const a of this.agents) a.ship.dispose();
    this.agents = [];
    this.bus.clear();
  }

  api(): Record<string, unknown> {
    return {
      setCount: (n: number) => this.setCount(n),
      stats: () => this.stats(),
      setOption: (name: 'simulation' | 'lod' | 'culling' | 'effects', on: boolean) => {
        if (name === 'simulation') this.simulate = on;
        else if (name === 'lod') this.renderer.forceLod = on ? null : 'vector';
        else if (name === 'culling') this.renderer.culling = on;
        else this.effectsOn = on;
      },
      setZoom: (zoom: number) => (this.ctx.camera.zoom = zoom),
      fit: () => this.fitCamera(),
    };
  }
}
