import { Container, Graphics } from 'pixi.js';
import {
  type ComponentFamily,
  DESIGN_FAMILY_IDS,
  type DesignFamilyId,
  type ModuleDefinition,
  type ModuleStats,
  type ModuleType,
  PALETTES,
  type Palette,
  ROLE_INFO,
  SIZE_CLASSES,
  type SizeClass,
} from '../../../src/core';
import { type DemoContext, enablePanZoom, type Section } from '../context';
import { checkbox, clear, field, fmt, h, select, statsTable } from '../ui';

export const MODULE_TYPE_LABELS: Record<ModuleType, string> = {
  engine: 'Triebwerk',
  thruster: 'Manövrierdüse',
  laser: 'Laser',
  railgun: 'Railgun',
  miningLaser: 'Bergbaulaser',
  reactor: 'Reaktor',
  battery: 'Batterie',
  shieldGenerator: 'Schildgenerator',
  fuelTank: 'Treibstofftank',
  cargoHold: 'Frachtmodul',
  hyperdrive: 'Hyperantrieb',
  sensor: 'Sensor',
  armor: 'Panzerung',
  repairSystem: 'Reparatursystem',
  hangar: 'Hangar',
};

const STAT_LABELS: Partial<Record<keyof ModuleStats, [string, string, number?]>> = {
  thrust: ['Schub', 'kN'],
  maneuverThrust: ['Manöverschub', 'kN'],
  fuelUse: ['Verbrauch', '/s', 2],
  powerOutput: ['Leistung', 'MW', 1],
  energyCapacity: ['Energiespeicher', 'MJ'],
  shieldCapacity: ['Schildkapazität', ''],
  shieldRegen: ['Schildregeneration', '/s', 1],
  shieldDelay: ['Regenerationsverzögerung', 's', 1],
  fuelCapacity: ['Treibstoff', ''],
  cargoCapacity: ['Frachtvolumen', 'm³'],
  hyperRange: ['Sprungreichweite', 'Lj', 1],
  hyperChargeTime: ['Ladezeit', 's', 1],
  hyperRatedMass: ['Nennmasse', 't'],
  sensorRange: ['Sensorreichweite', 'm'],
  hullBonus: ['Hüllenbonus', ''],
  armorRating: ['Panzerungswert', '', 2],
  repairRate: ['Reparaturrate', '/s', 1],
  damage: ['Schaden', ''],
  cooldown: ['Feuerpause', 's', 2],
  energyPerShot: ['Energie pro Schuss', 'MJ', 1],
  range: ['Reichweite', 'm'],
  projectileSpeed: ['Projektilgeschw.', 'm/s'],
  miningRate: ['Abbaurate', '/s', 1],
  hangarCapacity: ['Hangarplätze', ''],
};

export function moduleStatRows(m: ModuleDefinition): [string, string][] {
  const rows: [string, string][] = [];
  for (const [k, v] of Object.entries(m.stats)) {
    if (v === undefined) continue;
    const meta = STAT_LABELS[k as keyof ModuleStats];
    if (k === 'projectileSpeed' && v === 0) {
      rows.push(['Projektil', 'Strahl (sofort)']);
      continue;
    }
    rows.push([meta?.[0] ?? k, `${fmt(v, meta?.[2] ?? 0)}${meta?.[1] ? ` ${meta[1]}` : ''}`]);
  }
  return rows;
}

export function requirementText(m: ModuleDefinition): string[] {
  const r = m.requires;
  const out: string[] = [];
  if (r?.slotKinds) out.push(`Slottypen: ${r.slotKinds.join(', ')}`);
  if (r?.minShipSize) out.push(`Schiff mindestens ${r.minShipSize}`);
  if (r?.maxShipSize) out.push(`Schiff höchstens ${r.maxShipSize}`);
  if (r?.roles) out.push(`Rollen: ${r.roles.map((x) => ROLE_INFO[x].label).join(', ')}`);
  if (r?.maxPerShip) out.push(`Maximal ${r.maxPerShip}× pro Schiff`);
  return out;
}

interface Cell {
  def: ModuleDefinition;
  node: Container;
  frame: Graphics;
  x: number;
  y: number;
  label: HTMLDivElement;
}

const CELL = 10;

/** Module catalog: visual preview of every module plus filterable data sheet. */
export class ModulesSection implements Section {
  readonly id = 'module';
  readonly title = 'Modulkatalog';
  private ctx!: DemoContext;
  private root!: Container;
  private cells: Cell[] = [];
  private type: ModuleType | 'all' = 'all';
  private size: SizeClass | 'all' = 'all';
  private externalOnly = false;
  private family: DesignFamilyId = 'aquila';
  private palette: Palette = PALETTES[0] as Palette;
  private selected: string | null = null;
  private listEl!: HTMLElement;
  private detailEl!: HTMLElement;

  enter(ctx: DemoContext, params: Record<string, string>): void {
    this.ctx = ctx;
    this.root = new Container();
    ctx.scene.addChild(this.root);
    this.selected = params['select'] ?? this.selected;
    const types = [...new Set([...ctx.registry].map((m) => m.type))];
    this.listEl = h('div', { class: 'list', 'data-testid': 'module-list' });
    this.detailEl = h('div', { 'data-testid': 'module-details' });
    ctx.panel.append(
      h('h2', {}, 'Modulkatalog'),
      h('p', {}, `${ctx.registry.size} Moduldefinitionen in vier Größenklassen. Externe Module besitzen eine eigene Grafik; interne Module sind reine Ausrüstung.`),
      h(
        'div',
        { class: 'grid2' },
        field(
          'Modultyp',
          select([{ value: 'all', label: 'Alle Typen' }, ...types.map((t) => ({ value: t, label: MODULE_TYPE_LABELS[t] }))], this.type as string, (v) => {
            this.type = v as ModuleType | 'all';
            this.layout();
          }),
        ),
        field(
          'Größe',
          select([{ value: 'all', label: 'Alle Größen' }, ...SIZE_CLASSES.map((s) => ({ value: s, label: s }))], this.size as string, (v) => {
            this.size = v as SizeClass | 'all';
            this.layout();
          }),
        ),
        field(
          'Designfamilie',
          select(DESIGN_FAMILY_IDS.map((f) => ({ value: f, label: f })), this.family, (v) => {
            this.family = v;
            this.layout();
          }),
        ),
        field(
          'Lackierung',
          select(PALETTES.map((p) => ({ value: p.id, label: p.name })), this.palette.id, (v) => {
            this.palette = PALETTES.find((p) => p.id === v) ?? this.palette;
            this.layout();
          }),
        ),
      ),
      h(
        'div',
        { class: 'row' },
        checkbox('Nur externe Module', this.externalOnly, (v) => {
          this.externalOnly = v;
          this.layout();
        }),
      ),
      this.detailEl,
      h('h3', {}, 'Module'),
      this.listEl,
    );
    enablePanZoom(ctx, { minZoom: 1, maxZoom: 400, onClick: (x, y) => this.pick(x, y) });
    this.layout();
  }

  private modules(): ModuleDefinition[] {
    return [...this.ctx.registry]
      .filter((m) => (this.type === 'all' || m.type === this.type) && (this.size === 'all' || m.size === this.size) && (!this.externalOnly || m.external))
      .sort((a, b) => a.type.localeCompare(b.type) || SIZE_CLASSES.indexOf(a.size) - SIZE_CLASSES.indexOf(b.size) || a.id.localeCompare(b.id));
  }

  private layout(): void {
    for (const c of this.root.removeChildren()) c.destroy({ children: true });
    for (const c of this.cells) c.label.remove();
    this.cells = [];
    const mods = this.modules();
    const cols = Math.max(1, Math.ceil(Math.sqrt(mods.length * 1.6)));
    mods.forEach((def, i) => {
      const x = (i % cols) * CELL;
      const y = Math.floor(i / cols) * CELL;
      const node = new Container();
      node.position.set(x, y);
      const frame = new Graphics();
      node.addChild(frame);
      const art = this.moduleArt(def);
      const b = art.getLocalBounds();
      const s = (CELL * 0.62) / Math.max(b.width, b.height, 1e-3);
      art.scale.set(s);
      art.position.set(-(b.x + b.width / 2) * s, -(b.y + b.height / 2) * s - CELL * 0.05);
      node.addChild(art);
      this.root.addChild(node);
      const label = h('div', { class: 'label', 'data-module': def.id }, def.name, h('br'), h('small', {}, `${MODULE_TYPE_LABELS[def.type]} · ${def.size}${def.external ? '' : ' · intern'}`));
      this.ctx.labels.append(label);
      this.cells.push({ def, node, frame, x, y, label });
    });
    const rows = Math.max(1, Math.ceil(mods.length / cols));
    const cam = this.ctx.camera;
    cam.x = ((cols - 1) * CELL) / 2;
    cam.y = ((rows - 1) * CELL) / 2;
    cam.fit(cols * CELL, rows * CELL, 0.95);
    this.renderList();
    this.renderDetails();
    this.drawFrames();
  }

  /** Visual of an external module via the component library; internal modules get a generic box. */
  private moduleArt(def: ModuleDefinition): Container {
    const c = new Container();
    if (def.external && def.visual) {
      const geo = this.ctx.library.get(def.visual.component as ComponentFamily, def.size, { ...(def.visual.params ?? {}), family: this.family });
      c.addChild(new Graphics(this.ctx.cache.get(geo, this.palette, 'base')));
      if (geo.head) {
        const head = new Graphics(this.ctx.cache.get(geo, this.palette, 'head'));
        head.position.set(geo.head.pivot.x, geo.head.pivot.y);
        c.addChild(head);
      }
      return c;
    }
    const u = { S: 1, M: 1.4, L: 1.9, H: 2.5 }[def.size];
    const g = new Graphics();
    const col = this.palette.colors;
    g.roundRect(-u, -u * 0.7, u * 2, u * 1.4, u * 0.15).fill(col.secondary);
    g.roundRect(-u * 0.85, -u * 0.55, u * 1.7, u * 1.1, u * 0.1).fill(col.hull);
    g.rect(-u * 0.85, -u * 0.12, u * 1.7, u * 0.24).fill(col.accent);
    for (let i = 0; i < 3; i++) g.circle(-u * 0.5 + i * u * 0.5, u * 0.35, u * 0.08).fill(col.light);
    c.addChild(g);
    return c;
  }

  private drawFrames(): void {
    for (const c of this.cells) {
      const sel = c.def.id === this.selected;
      c.frame.clear();
      c.frame
        .roundRect(-CELL * 0.46, -CELL * 0.46, CELL * 0.92, CELL * 0.92, CELL * 0.05)
        .fill({ color: 0x0f1522, alpha: 0.7 })
        .stroke({ color: sel ? 0xffd24a : c.def.external ? 0x22304a : 0x1a2233, width: sel ? CELL * 0.015 : CELL * 0.008 });
      c.label.classList.toggle('selected', sel);
    }
  }

  private renderList(): void {
    clear(this.listEl);
    for (const c of this.cells) {
      const m = c.def;
      this.listEl.append(
        h(
          'button',
          { class: `item${m.id === this.selected ? ' selected' : ''}`, 'data-module': m.id, onclick: () => this.select(m.id, true) },
          h('span', {}, m.name),
          h('span', { class: `tag${m.external ? ' ext' : ''}` }, `${m.size} · ${m.external ? 'extern' : 'intern'}`),
          h('span', { class: 'meta' }, `${MODULE_TYPE_LABELS[m.type]} · ${fmt(m.mass, 1)} t · ${fmt(m.powerDraw, 1)} MW · ${fmt(m.price)} Cr`),
        ),
      );
    }
  }

  private renderDetails(): void {
    clear(this.detailEl);
    const m = this.ctx.registry.get(this.selected ?? '');
    if (!m) return;
    const req = requirementText(m);
    this.detailEl.append(
      h('h3', {}, 'Auswahl'),
      h('h2', { 'data-testid': 'selected-module' }, m.name),
      h('p', {}, `${MODULE_TYPE_LABELS[m.type]} · Größe ${m.size} · ${m.external ? 'extern sichtbar' : 'intern'}${m.manufacturer ? ` · ${m.manufacturer}` : ''}`),
      m.description ? h('p', {}, m.description) : '',
      statsTable([
        ['ID', m.id],
        ['Masse', `${fmt(m.mass, 1)} t`],
        ['Energiebedarf', `${fmt(m.powerDraw, 1)} MW`],
        ['Priorität', String(m.priority)],
        ['Preis', `${fmt(m.price)} Cr`],
        ...moduleStatRows(m),
      ]),
      req.length ? h('p', {}, `Anforderungen: ${req.join(' · ')}`) : '',
    );
  }

  private pick(x: number, y: number): void {
    const c = this.cells.find((c) => Math.abs(c.x - x) < CELL / 2 && Math.abs(c.y - y) < CELL / 2);
    this.select(c?.def.id ?? null, false);
  }

  select(id: string | null, focus: boolean): void {
    this.selected = id;
    this.renderList();
    this.renderDetails();
    this.drawFrames();
    const c = this.cells.find((c) => c.def.id === id);
    if (c && focus) {
      this.ctx.camera.x = c.x;
      this.ctx.camera.y = c.y;
    }
  }

  frame(): void {
    const cam = this.ctx.camera;
    cam.apply(this.root);
    const showLabels = cam.zoom * CELL > 110;
    const rect = cam.viewRect(CELL);
    for (const c of this.cells) {
      c.node.visible = c.x >= rect.minX && c.x <= rect.maxX && c.y >= rect.minY && c.y <= rect.maxY;
      const p = cam.worldToScreen(c.x, c.y + CELL * 0.3);
      const vis = showLabels && c.node.visible;
      c.label.style.display = vis ? '' : 'none';
      if (vis) c.label.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, 0)`;
    }
  }

  leave(): void {
    this.cells = [];
  }

  api(): Record<string, unknown> {
    return { count: () => this.cells.length, select: (id: string) => this.select(id, true), selected: () => this.selected };
  }
}
