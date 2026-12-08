import { Container, Graphics } from 'pixi.js';
import {
  type DamageType,
  EventBus,
  Rng,
  ShipController,
  type ShipEventMap,
  type ShipTemplate,
  type Vec2,
  type WeaponFiredEvent,
  worldToLocal,
} from '../../../src/core';
import { EFFECT_COLORS, EffectsSystem, type HitResult, ShipRenderer } from '../../../src/pixi';
import { type DemoContext, pointerWorld, type Section, templateSubtitle } from '../context';
import { bar, checkbox, clear, field, fmt, h, Message, select } from '../ui';

interface Asteroid {
  g: Graphics;
  x: number;
  y: number;
  baseRadius: number;
  radius: number;
  ore: number;
  maxOre: number;
}

interface Drone {
  ship: ShipController;
  anchor: Vec2;
  waypoint: Vec2;
  waypointTimer: number;
  destroyedAt: number | null;
  removed: boolean;
  fireTimer: number;
}

interface LogEntry {
  text: string;
  kind: 'info' | 'warn' | 'bad' | 'good';
  count: number;
}

const JUMP_METERS = 4000;
const DRONE_COUNT = 4;
const ASTEROID_COUNT = 14;

/** Segment p0->p1 against the unit circle after normalising by an ellipse. Returns t in [0, 1] or null. */
function segmentEllipse(p0: Vec2, p1: Vec2, cx: number, cy: number, rx: number, ry: number): number | null {
  const px = (p0.x - cx) / rx;
  const py = (p0.y - cy) / ry;
  const dx = (p1.x - p0.x) / rx;
  const dy = (p1.y - p0.y) / ry;
  const c = px * px + py * py - 1;
  if (c <= 0) return 0;
  const a = dx * dx + dy * dy;
  if (a < 1e-12) return null;
  const b = 2 * (px * dx + py * dy);
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : null;
}

/** Interactive test flight: steering, weapons, shields, mining, cargo and hyperjump. */
export class FlightSection implements Section {
  readonly id = 'testflug';
  readonly title = 'Testflug';
  private ctx!: DemoContext;
  private renderer!: ShipRenderer;
  private effects!: EffectsSystem;
  private bus!: EventBus<ShipEventMap>;
  private player!: ShipController;
  private readonly ships = new Map<string, ShipController>();
  private drones: Drone[] = [];
  private asteroids: Asteroid[] = [];
  private asteroidLayer!: Container;
  private overlay!: Graphics;
  private sector = 1;
  private time = 0;
  private hudTimer = 0;
  private oreFraction = 0;
  private mining = false;
  private shootBack = false;
  private templateId: string | null = null;
  private log: LogEntry[] = [];
  private logEl!: HTMLElement;
  private readonly msg = new Message();
  private hudEl!: HTMLElement;
  private rng = new Rng('testflug');
  private droneCounter = 0;

  enter(ctx: DemoContext, params: Record<string, string>): void {
    this.ctx = ctx;
    this.time = 0;
    this.sector = 1;
    this.log = [];
    this.mining = false;
    this.oreFraction = 0;
    this.ships.clear();
    this.drones = [];
    this.asteroids = [];
    this.rng = new Rng('testflug');
    this.bus = new EventBus<ShipEventMap>();
    this.renderer = new ShipRenderer({ library: ctx.library, renderer: ctx.app.renderer, cache: ctx.cache });
    this.asteroidLayer = new Container();
    this.asteroidLayer.label = 'asteroids';
    this.renderer.world.addChildAt(this.asteroidLayer, 0);
    this.effects = new EffectsSystem({
      viewOf: (id) => this.renderer.get(id),
      shipOf: (id) => this.ships.get(id),
      hitResolver: (shot, from, to) => this.resolveHit(shot, from, to),
    });
    this.renderer.effectLayer.addChild(this.effects.container);
    this.overlay = new Graphics();
    this.renderer.world.addChild(this.overlay);
    ctx.scene.addChild(this.renderer.world);
    ctx.track(this.effects.attach(this.bus));

    this.player = this.createPlayer(params);
    this.ships.set(this.player.id, this.player);
    this.renderer.add(this.player);
    this.buildSector({ x: 0, y: 0 });
    this.subscribeLog();

    const L = this.player.definition.dimensions.length;
    ctx.camera.zoom = Math.min(ctx.camera.width, ctx.camera.height) / Math.max(L * 6, 380);
    ctx.camera.x = this.player.state.position.x;
    ctx.camera.y = this.player.state.position.y;

    this.buildPanel();
    this.hudEl = h('div', { class: 'hud-box', 'data-testid': 'flight-hud' });
    ctx.hud.append(this.hudEl);
    this.bindInput();
    this.renderHud();
  }

  // ---------------------------------------------------------------------------
  // Setup
  // ---------------------------------------------------------------------------

  private templates(): ShipTemplate[] {
    const list = [...this.ctx.catalog];
    const shared = this.ctx.shared.template;
    if (shared && !list.some((t) => t.id === shared.id)) list.unshift(shared);
    return list;
  }

  private createPlayer(params: Record<string, string>): ShipController {
    const { registry, library } = this.ctx;
    const shared = this.ctx.shared.ship;
    if (params['ship'] === 'shared' && shared) {
      const ship = ShipController.fromData(shared, { registry, library, events: this.bus });
      ship.state.position = { x: 0, y: 0 };
      ship.state.velocity = { x: 0, y: 0 };
      ship.state.angle = -Math.PI / 2;
      ship.state.hyperjump = { phase: 'idle', progress: 0, distance: 0 };
      this.templateId = null;
      return ship;
    }
    const list = this.templates();
    const wanted = params['template'] ?? this.templateId;
    const t = list.find((x) => x.id === wanted) ?? list.find((x) => x.definition.role === 'corvette') ?? (list[0] as ShipTemplate);
    this.templateId = t.id;
    return ShipController.fromTemplate(t, { registry, library, events: this.bus, id: 'spieler', position: { x: 0, y: 0 }, angle: -Math.PI / 2, faction: 'spieler' });
  }

  private buildSector(center: Vec2): void {
    for (const a of this.asteroids) a.g.destroy();
    this.asteroids = [];
    const rng = new Rng(`sektor-${this.sector}`);
    for (let i = 0; i < ASTEROID_COUNT; i++) {
      const ang = rng.range(0, Math.PI * 2);
      const dist = rng.range(220, 950);
      const r = rng.range(8, 42);
      const g = new Graphics();
      const pts: number[] = [];
      const n = rng.int(7, 12);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        const rr = r * rng.range(0.72, 1.12);
        pts.push(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      const shade = rng.int(0, 2);
      g.poly(pts).fill([0x5d554c, 0x4d4a47, 0x665a4a][shade] ?? 0x5d554c).stroke({ width: Math.max(0.6, r * 0.05), color: 0x2a2622 });
      g.circle(r * 0.25, -r * 0.2, r * 0.18).fill({ color: 0xc8922f, alpha: 0.7 });
      g.circle(-r * 0.35, r * 0.3, r * 0.12).fill({ color: 0xc8922f, alpha: 0.6 });
      const x = center.x + Math.cos(ang) * dist;
      const y = center.y + Math.sin(ang) * dist;
      g.position.set(x, y);
      g.rotation = rng.range(0, Math.PI * 2);
      this.asteroidLayer.addChild(g);
      const ore = Math.round(r * r * 0.35);
      this.asteroids.push({ g, x, y, baseRadius: r, radius: r, ore, maxOre: ore });
    }
    if (!this.drones.length) {
      for (let i = 0; i < DRONE_COUNT; i++) this.drones.push(this.createDrone(center));
    } else {
      for (const d of this.drones) this.respawnDrone(d, center);
    }
  }

  private droneTemplates(): ShipTemplate[] {
    const small = this.ctx.catalog.filter((t) => t.definition.sizeClass === 'S');
    return small.length ? small : this.ctx.catalog;
  }

  private dronePosition(center: Vec2): Vec2 {
    const ang = this.rng.range(0, Math.PI * 2);
    const dist = this.rng.range(380, 720);
    return { x: center.x + Math.cos(ang) * dist, y: center.y + Math.sin(ang) * dist };
  }

  private createDrone(center: Vec2): Drone {
    const pool = this.droneTemplates();
    const t = pool[this.rng.int(0, pool.length - 1)] as ShipTemplate;
    const pos = this.dronePosition(center);
    const ship = ShipController.fromTemplate(t, {
      registry: this.ctx.registry,
      library: this.ctx.library,
      events: this.bus,
      id: `ziel-${++this.droneCounter}`,
      name: `Ziel ${this.droneCounter}`,
      position: pos,
      angle: this.rng.range(-Math.PI, Math.PI),
      faction: 'ziel',
    });
    this.ships.set(ship.id, ship);
    this.renderer.add(ship);
    return { ship, anchor: { ...pos }, waypoint: { ...pos }, waypointTimer: 0, destroyedAt: null, removed: false, fireTimer: 1 + this.rng.range(0, 1) };
  }

  private respawnDrone(d: Drone, center: Vec2): void {
    const pos = this.dronePosition(center);
    const ship = d.ship;
    ship.resetResources();
    ship.repairModules();
    ship.state.position = { ...pos };
    ship.state.velocity = { x: 0, y: 0 };
    ship.state.angle = this.rng.range(-Math.PI, Math.PI);
    d.anchor = { ...pos };
    d.waypoint = { ...pos };
    d.destroyedAt = null;
    if (d.removed || !this.renderer.has(ship.id)) this.renderer.add(ship);
    d.removed = false;
  }

  private buildPanel(): void {
    const ctx = this.ctx;
    const p = this.player;
    const options = this.templates().map((t) => ({ value: t.id, label: `${t.name} – ${templateSubtitle(t)}` }));
    if (!this.templateId) options.unshift({ value: '__shared', label: `${p.name} (aus Ausrüstung)` });
    this.logEl = h('div', { class: 'log', 'data-testid': 'flight-log' });
    const hasMining = p.modulesOfType('miningLaser').length > 0;
    const hasDrive = p.modulesOfType('hyperdrive').length > 0;
    const miner = this.ctx.catalog.find((t) => t.definition.role === 'miner');
    ctx.panel.append(
      h('h2', {}, 'Testflug'),
      field('Schiff', select(options, this.templateId ?? '__shared', (v) => v !== '__shared' && ctx.navigate('testflug', { template: v }), { 'data-testid': 'flight-ship' })),
      h('p', {}, `${p.name} · ${templateSubtitle({ id: '', name: p.name, definition: p.definition, palette: p.palette, loadout: {}, source: 'manual' })}`),
      this.msg.el,
      h(
        'div',
        { class: 'keys' },
        ...(
          [
            ['W / S', 'Schub vor / zurück'],
            ['A / D', 'Drehen'],
            ['Q / E', 'Seitlich schieben'],
            ['X', 'Bremsen (halten)'],
            ['Maus', 'Zielen (Türme folgen)'],
            ['Links / Leertaste', 'Waffengruppe 1'],
            ['Rechts', 'Waffengruppe 2'],
            ['M', 'Bergbaulaser an/aus'],
            ['F', 'Flugassistent an/aus'],
            ['J', 'Hyperantrieb laden / springen / abbrechen'],
            ['Mausrad', 'Zoom'],
          ] as const
        ).map(([k, v]) => h('div', {}, h('kbd', {}, k), ' ', v)),
      ),
      !hasMining ? h('div', { class: 'msg info' }, 'Kein Bergbaulaser eingebaut. ', miner ? h('button', { class: 'btn small', 'data-testid': 'fly-miner', onclick: () => ctx.navigate('testflug', { template: miner.id }) }, `${miner.name} fliegen`) : '') : '',
            !hasDrive ? h('p', { class: 'msg info' }, 'Kein Hyperantrieb eingebaut – Sprünge sind nicht möglich.') : '',
      checkbox('Flugassistent', p.state.controls.flightAssist, (v) => p.setFlightAssist(v), { 'data-testid': 'flight-assist' }),
      checkbox('Ziele schießen zurück', this.shootBack, (v) => (this.shootBack = v), { 'data-testid': 'shoot-back' }),
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'btn', onclick: () => this.restore() }, 'Reparieren & Auftanken'),
        h('button', { class: 'btn', onclick: () => this.dumpCargo() }, 'Ladung abwerfen'),
        h('button', { class: 'btn', onclick: () => this.handToEquipment() }, 'Ausrüsten'),
      ),
      h('h3', {}, 'Ereignisse'),
      this.logEl,
    );
  }

  private bindInput(): void {
    const ctx = this.ctx;
    ctx.listen(window, 'keydown', (e) => {
      if (e.repeat || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (e.code === 'KeyM') this.toggleMining();
      else if (e.code === 'KeyF') this.player.setFlightAssist(!this.player.state.controls.flightAssist);
      else if (e.code === 'KeyJ') this.jump();
    });
    ctx.listen(
      ctx.canvas,
      'wheel',
      (e) => {
        e.preventDefault();
        ctx.camera.zoom = Math.min(30, Math.max(0.04, ctx.camera.zoom * Math.exp(-e.deltaY * 0.0015)));
      },
      { passive: false },
    );
  }

  private subscribeLog(): void {
    const b = this.bus;
    const mine = (id: string) => id === this.player.id;
    const offs = [
      b.on('weaponFireFailed', (e) => {
        if (mine(e.shipId) && e.reason === 'energy') this.addLog('Waffe: zu wenig Energie', 'warn');
      }),
      b.on('energyShortage', (e) => mine(e.shipId) && this.addLog(`Energiemangel – abgeschaltet: ${e.shedSlots.join(', ') || '–'}`, 'warn')),
      b.on('modulePowerChanged', (e) => mine(e.shipId) && e.reason === 'restored' && this.addLog(`Energie wiederhergestellt: ${e.slotId}`, 'good')),
      b.on('shieldCollapsed', (e) => mine(e.shipId) && this.addLog('Schild zusammengebrochen', 'bad')),
      b.on('shieldRestored', (e) => mine(e.shipId) && this.addLog('Schild wieder aktiv', 'good')),
      b.on('moduleDamaged', (e) => mine(e.shipId) && this.addLog(`Modul beschädigt: ${e.slotId} (${fmt(e.condition * 100)} %)`, 'bad')),
      b.on('cargoRejected', (e) => mine(e.shipId) && this.addLog(e.reason === 'capacity' ? 'Frachtraum voll' : 'Ladung nicht vorhanden', 'warn')),
      b.on('fuelChanged', (e) => mine(e.shipId) && e.reason === 'depleted' && this.addLog('Treibstoff leer', 'bad')),
      b.on('hyperjump', (e) => {
        if (!mine(e.shipId)) return;
        const texts: Record<string, string> = { charging: 'Hyperantrieb lädt …', ready: 'Hyperantrieb bereit – J zum Springen', executed: `Sprung ausgeführt (${fmt(e.distance, 1)} Lj)`, cancelled: 'Sprung abgebrochen' };
        const text = texts[e.phase];
        if (text) this.addLog(text, e.phase === 'cancelled' ? 'warn' : 'info');
      }),
      b.on('shipDestroyed', (e) => {
        if (mine(e.shipId)) {
          this.addLog('Eigenes Schiff zerstört', 'bad');
          this.msg.show('err', 'Schiff zerstört. „Reparieren & Auftanken“ stellt es wieder her.');
          this.mining = false;
          return;
        }
        const d = this.drones.find((x) => x.ship.id === e.shipId);
        if (d) {
          d.destroyedAt = this.time;
          this.addLog(`${d.ship.name} zerstört`, 'good');
        }
      }),
      b.on('miningTick', (e) => {
        if (mine(e.shipId)) this.onMiningTick(e.origin, e.target, e.amount);
      }),
    ];
    this.ctx.track(() => offs.forEach((o) => o()));
  }

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

  private addLog(text: string, kind: LogEntry['kind']): void {
    const last = this.log[0];
    if (last && last.text === text) last.count++;
    else this.log.unshift({ text, kind, count: 1 });
    if (this.log.length > 40) this.log.length = 40;
    this.renderLog();
  }

  private renderLog(): void {
    if (!this.logEl) return;
    this.logEl.replaceChildren(...this.log.slice(0, 14).map((l) => h('div', { class: `log-${l.kind}` }, l.count > 1 ? `${l.text} ×${l.count}` : l.text)));
  }

  toggleMining(on = !this.mining): number {
    const n = this.player.setMiningLaser(on && !this.player.state.destroyed);
    this.mining = on && n > 0;
    if (on && n === 0) this.addLog('Kein Bergbaulaser verfügbar', 'warn');
    return n;
  }

  jump(): string {
    const p = this.player;
    const hj = p.state.hyperjump;
    if (hj.phase === 'charging') {
      p.cancelHyperjump();
      return 'cancelled';
    }
    if (hj.phase === 'ready') {
      const r = p.executeJump();
      if (!r.ok) {
        this.addLog(r.reason, 'warn');
        return r.code;
      }
      const a = p.state.angle;
      p.state.position = { x: p.state.position.x + Math.cos(a) * JUMP_METERS, y: p.state.position.y + Math.sin(a) * JUMP_METERS };
      this.sector++;
      this.mining = false;
      p.setMiningLaser(false);
      this.buildSector(p.state.position);
      const L = p.definition.dimensions.length;
      this.effects.glow(p.state.position, EFFECT_COLORS.hyper, L * 4, 0.8);
      this.effects.ring(p.state.position, EFFECT_COLORS.hyper, L * 4, L * 0.5, 0.6);
      this.ctx.camera.x = p.state.position.x;
      this.ctx.camera.y = p.state.position.y;
      return 'executed';
    }
    const distance = Math.max(0.5, Math.min(3, p.stats.hyperRange));
    const r = p.prepareHyperjump(distance);
    if (!r.ok) this.addLog(r.reason, 'warn');
    return r.code;
  }

  private restore(): void {
    const p = this.player;
    p.resetResources();
    p.repairModules();
    this.msg.clear();
    this.addLog('Schiff repariert und aufgetankt', 'good');
  }

  private dumpCargo(): void {
    for (const c of [...this.player.state.cargo]) this.player.unloadCargo(c.itemId, c.quantity);
  }

  private handToEquipment(): void {
    this.ctx.shared.ship = this.player.toData();
    this.ctx.navigate('ausruestung', { ship: 'shared' });
  }

  private onMiningTick(origin: Vec2, target: Vec2, amount: number): void {
    let best: Asteroid | null = null;
    let bestT = Infinity;
    for (const a of this.asteroids) {
      if (a.ore <= 0) continue;
      const t = segmentEllipse(origin, target, a.x, a.y, a.radius, a.radius);
      if (t !== null && t < bestT) {
        bestT = t;
        best = a;
      }
    }
    if (!best) return;
    const mined = Math.min(best.ore, amount);
    best.ore -= mined;
    this.oreFraction += mined;
    const whole = Math.floor(this.oreFraction);
    if (whole > 0) {
      const r = this.player.loadCargo('erz', whole, 1, 2);
      this.oreFraction -= r.accepted;
      if (r.accepted < whole) this.oreFraction = 0;
    }
    if (best.ore <= 0) {
      this.effects.burst({ x: best.x, y: best.y }, EFFECT_COLORS.mining, 24, best.baseRadius * 1.4, 0.8, best.baseRadius * 0.12);
      best.g.visible = false;
      this.addLog('Asteroid abgebaut', 'good');
    } else {
      best.radius = best.baseRadius * (0.45 + 0.55 * Math.sqrt(best.ore / best.maxOre));
      best.g.scale.set(best.radius / best.baseRadius);
    }
  }

  /** Collision of a shot segment with shields, hulls and asteroids. Applies damage to the closest hit. */
  private resolveHit(shot: WeaponFiredEvent, from: Vec2, to: Vec2): HitResult | null {
    const shooterIsDrone = shot.shipId !== this.player.id;
    let bestT = Infinity;
    let hitShip: ShipController | null = null;
    let hitAsteroid = false;
    const segLen = Math.hypot(to.x - from.x, to.y - from.y);
    for (const ship of this.ships.values()) {
      if (ship.id === shot.shipId || ship.state.destroyed) continue;
      if (shooterIsDrone && ship.id !== this.player.id) continue;
      const d = ship.definition;
      const pos = ship.state.position;
      const reach = Math.max(d.dimensions.length, d.dimensions.width) + segLen;
      if (Math.abs(pos.x - from.x) > reach || Math.abs(pos.y - from.y) > reach) continue;
      const lf = worldToLocal(from, pos, ship.state.angle);
      const lt = worldToLocal(to, pos, ship.state.angle);
      const sh = d.visual.shield;
      const t =
        ship.state.shield > 0
          ? segmentEllipse(lf, lt, sh.cx, sh.cy, sh.rx, sh.ry)
          : segmentEllipse(lf, lt, sh.cx, sh.cy, d.dimensions.length * 0.47, d.dimensions.width * 0.36);
      if (t !== null && t < bestT) {
        bestT = t;
        hitShip = ship;
        hitAsteroid = false;
      }
    }
    for (const a of this.asteroids) {
      if (a.ore <= 0) continue;
      const t = segmentEllipse(from, to, a.x, a.y, a.radius, a.radius);
      if (t !== null && t < bestT) {
        bestT = t;
        hitShip = null;
        hitAsteroid = true;
      }
    }
    if (!Number.isFinite(bestT)) return null;
    const point = { x: from.x + (to.x - from.x) * bestT, y: from.y + (to.y - from.y) * bestT };
    if (hitShip) {
      hitShip.applyDamage(shot.damage, shot.damageType, { worldPoint: point, shotId: shot.shotId, sourceId: shot.shipId });
      return { point, silent: true };
    }
    return hitAsteroid ? { point } : null;
  }

  // ---------------------------------------------------------------------------
  // Frame
  // ---------------------------------------------------------------------------

  frame(dt: number): void {
    const ctx = this.ctx;
    const p = this.player;
    const k = ctx.keys;
    this.time += dt;
    if (!p.state.destroyed) {
      p.setThrottle((k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0));
      p.setTurn((k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0));
      p.setStrafe((k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0));
      p.brake(k.has('KeyX'));
      p.setAim(ctx.pointer.inside ? pointerWorld(ctx) : null);
      if (k.has('Space') || (ctx.pointer.inside && ctx.pointer.buttons & 1)) p.fireGroup(1);
      if (ctx.pointer.inside && ctx.pointer.buttons & 2) p.fireGroup(2);
    }
    this.updateDrones(dt);
    for (const s of this.ships.values()) s.update(dt);
    this.effects.update(dt);

    const cam = ctx.camera;
    const f = Math.min(1, dt * 8);
    cam.x += (p.state.position.x - cam.x) * f;
    cam.y += (p.state.position.y - cam.y) * f;
    this.renderer.update(cam, dt);
    this.drawOverlay();

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.1;
      this.renderHud();
    }
  }

  private updateDrones(dt: number): void {
    const p = this.player;
    for (const d of this.drones) {
      const s = d.ship;
      if (d.destroyedAt !== null) {
        if (!d.removed && this.time - d.destroyedAt > 1.6) {
          this.renderer.remove(s.id);
          d.removed = true;
        }
        if (this.time - d.destroyedAt > 6) this.respawnDrone(d, p.state.position);
        continue;
      }
      d.waypointTimer -= dt;
      const pos = s.state.position;
      const dist = Math.hypot(d.waypoint.x - pos.x, d.waypoint.y - pos.y);
      if (d.waypointTimer <= 0 || dist < 25) {
        const a = this.rng.range(0, Math.PI * 2);
        const r = this.rng.range(40, 180);
        d.waypoint = { x: d.anchor.x + Math.cos(a) * r, y: d.anchor.y + Math.sin(a) * r };
        d.waypointTimer = this.rng.range(4, 9);
      }
      s.setTargetHeading(Math.atan2(d.waypoint.y - pos.y, d.waypoint.x - pos.x));
      s.setThrottle(dist > 30 ? 0.3 : 0);
      const pp = p.state.position;
      const toPlayer = Math.hypot(pp.x - pos.x, pp.y - pos.y);
      if (this.shootBack && !p.state.destroyed && toPlayer < 1000) {
        s.setAim(pp);
        d.fireTimer -= dt;
        if (d.fireTimer <= 0) {
          s.fireGroup(1, pp);
          d.fireTimer = 0.6 + this.rng.range(0, 0.8);
        }
      } else s.setAim(null);
    }
  }

  private drawOverlay(): void {
    const g = this.overlay;
    const z = this.ctx.camera.zoom;
    g.clear();
    for (const d of this.drones) {
      if (d.destroyedAt !== null || !this.renderer.get(d.ship.id)?.visible) continue;
      const s = d.ship;
      const r = this.renderer.get(s.id)?.radius ?? s.definition.dimensions.length / 2;
      const w = Math.max(s.definition.dimensions.length, 36 / z);
      const bh = 3 / z;
      const x = s.state.position.x - w / 2;
      const y = s.state.position.y - r - 10 / z;
      const st = s.stats;
      g.rect(x, y, w, bh * 2 + 1 / z).fill({ color: 0x000000, alpha: 0.55 });
      if (st.maxShield > 0) g.rect(x, y, (w * s.state.shield) / st.maxShield, bh).fill({ color: EFFECT_COLORS.shield, alpha: 0.9 });
      g.rect(x, y + bh + 1 / z, (w * s.state.hull) / st.maxHull, bh).fill({ color: 0x7dd97d, alpha: 0.9 });
    }
    if (this.ctx.pointer.inside && !this.player.state.destroyed) {
      const m = pointerWorld(this.ctx);
      const s = 9 / z;
      g.circle(m.x, m.y, s).stroke({ width: 1.4 / z, color: 0xffffff, alpha: 0.7 });
      g.moveTo(m.x - s * 1.7, m.y).lineTo(m.x - s * 0.6, m.y).moveTo(m.x + s * 0.6, m.y).lineTo(m.x + s * 1.7, m.y);
      g.moveTo(m.x, m.y - s * 1.7).lineTo(m.x, m.y - s * 0.6).moveTo(m.x, m.y + s * 0.6).lineTo(m.x, m.y + s * 1.7);
      g.stroke({ width: 1.4 / z, color: 0xffffff, alpha: 0.7 });
    }
  }

  private renderHud(): void {
    const p = this.player;
    const st = p.state;
    const s = p.stats;
    const flow = p.energyFlow;
    const speed = Math.hypot(st.velocity.x, st.velocity.y);
    const hj = st.hyperjump;
    const cargo = p.cargoVolume;
    const ore = st.cargo.find((c) => c.itemId === 'erz')?.quantity ?? 0;
    const jumpText = hj.phase === 'idle' ? 'Hyperantrieb bereit zum Laden' : hj.phase === 'charging' ? `Lädt ${fmt(hj.progress * 100)} %` : 'Sprungbereit – J';
    clear(this.hudEl);
    this.hudEl.append(
      bar('hull', st.hull / s.maxHull, `Hülle ${fmt(st.hull)} / ${fmt(s.maxHull)}`),
      bar('shield', s.maxShield > 0 ? st.shield / s.maxShield : 0, `Schild ${fmt(st.shield)} / ${fmt(s.maxShield)}`),
      bar('energy', s.energyCapacity > 0 ? st.energy / s.energyCapacity : 0, `Energie ${fmt(st.energy)} / ${fmt(s.energyCapacity)}`),
      bar('fuel', s.fuelCapacity > 0 ? st.fuel / s.fuelCapacity : 0, `Treibstoff ${fmt(st.fuel, 1)} / ${fmt(s.fuelCapacity)}`),
      bar('cargo', s.cargoCapacity > 0 ? cargo / s.cargoCapacity : 0, `Fracht ${fmt(cargo)} / ${fmt(s.cargoCapacity)} m³ · Erz ${fmt(ore)}`),
      bar('jump', hj.phase === 'ready' ? 1 : hj.progress, jumpText),
      h(
        'div',
        { class: 'hud-line', 'data-testid': 'hud-speed' },
        `${fmt(speed)} m/s · Max ${fmt(s.maxSpeed)} · Energie +${fmt(flow.production, 1)} / −${fmt(flow.consumption, 1)} pro s`,
      ),
      h(
        'div',
        { class: 'hud-line' },
        `Sektor ${this.sector} · Assistent ${st.controls.flightAssist ? 'an' : 'aus'} · Bergbau ${this.mining ? 'an' : 'aus'}${flow.shed.length ? ` · Abgeschaltet: ${flow.shed.join(', ')}` : ''}`,
      ),
    );
  }

  leave(): void {
    this.effects.destroy();
    this.renderer.destroy();
    for (const s of this.ships.values()) s.dispose();
    this.ships.clear();
    this.drones = [];
    this.asteroids = [];
    this.bus.clear();
  }

  api(): Record<string, unknown> {
    return {
      player: () => ({ id: this.player.id, name: this.player.name, state: this.player.state, stats: this.player.stats, energyFlow: this.player.energyFlow, loadout: this.player.loadout() }),
      fire: (group = 1, aim?: Vec2) => this.player.fireGroup(group, aim),
      setMining: (on: boolean) => this.toggleMining(on),
      jump: () => this.jump(),
      damage: (amount: number, type: DamageType = 'energy') => this.player.applyDamage(amount, type),
      restore: () => this.restore(),
      setShootBack: (on: boolean) => (this.shootBack = on),
      targets: () => this.drones.map((d) => ({ id: d.ship.id, hull: d.ship.state.hull, shield: d.ship.state.shield, destroyed: d.ship.state.destroyed, position: d.ship.state.position })),
      /** Places a target straight in front of the player. */
      placeTarget: (distance = 160, index = 0) => {
        const d = this.drones[index];
        if (!d) return null;
        const p = this.player.state;
        const pos = { x: p.position.x + Math.cos(p.angle) * distance, y: p.position.y + Math.sin(p.angle) * distance };
        if (d.destroyedAt !== null) this.respawnDrone(d, pos);
        d.ship.state.position = { ...pos };
        d.ship.state.velocity = { x: 0, y: 0 };
        d.anchor = { ...pos };
        d.waypoint = { ...pos };
        return pos;
      },
      /** Places an asteroid straight in front of the player (inside mining range). */
      placeAsteroid: (distance = 60) => {
        const a = this.asteroids.find((x) => x.ore > 0);
        if (!a) return null;
        const p = this.player.state;
        const L = this.player.definition.dimensions.length;
        const d = distance + L / 2 + a.radius;
        a.x = p.position.x + Math.cos(p.angle) * d;
        a.y = p.position.y + Math.sin(p.angle) * d;
        a.g.position.set(a.x, a.y);
        return { x: a.x, y: a.y, radius: a.radius };
      },
      asteroids: () => this.asteroids.map((a) => ({ x: a.x, y: a.y, ore: a.ore, radius: a.radius })),
      log: () => this.log.map((l) => l.text),
      effects: () => this.effects.stats,
      stats: () => this.renderer.stats,
      sector: () => this.sector,
    };
  }
}
