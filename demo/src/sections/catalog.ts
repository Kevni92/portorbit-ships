import { composeShipVisual, ROLE_INFO, SHIP_ROLES, ShipController, type ShipRole, type ShipTemplate, SIZE_CLASSES, type SizeClass } from '../../../src/core';
import { ShipRenderer, type ShipView } from '../../../src/pixi';
import { type DemoContext, enablePanZoom, familyName, type Section, statRows, templateSubtitle } from '../context';
import { clear, field, fmt, h, select, statsTable } from '../ui';

type Mode = 'grid' | 'scale';

interface Item {
  template: ShipTemplate;
  view: ShipView;
  label: HTMLDivElement;
  /** World center and radius for picking and labels. */
  cx: number;
  cy: number;
  r: number;
  labelY: number;
}

const CELL = 100;
const COLS = 6;

export class CatalogSection implements Section {
  readonly id = 'katalog';
  readonly title = 'Schiffskatalog';
  private ctx!: DemoContext;
  private renderer!: ShipRenderer;
  private items: Item[] = [];
  private mode: Mode = 'grid';
  private selected: string | null = null;
  private roleFilter: ShipRole | 'all' = 'all';
  private sizeFilter: SizeClass | 'all' = 'all';
  private listEl!: HTMLElement;
  private detailEl!: HTMLElement;
  private scalebar!: HTMLDivElement;
  private modeButtons = new Map<Mode, HTMLButtonElement>();

  enter(ctx: DemoContext, params: Record<string, string>): void {
    this.ctx = ctx;
    this.renderer = new ShipRenderer({ library: ctx.library, renderer: ctx.app.renderer, cache: ctx.cache });
    ctx.scene.addChild(this.renderer.world);
    if (params['mode'] === 'scale' || params['mode'] === 'grid') this.mode = params['mode'];
    this.selected = params['select'] ?? this.selected;
    this.buildPanel();
    this.scalebar = h('div', { class: 'scalebar', 'data-testid': 'scalebar' });
    ctx.labels.append(this.scalebar);
    enablePanZoom(ctx, { minZoom: 0.005, maxZoom: 40, onClick: (x, y) => this.pick(x, y) });
    this.layout();
  }

  private buildPanel(): void {
    const { panel, catalog } = this.ctx;
    const modeRow = h('div', { class: 'row' });
    for (const [m, label] of [
      ['grid', 'Raster'],
      ['scale', 'Maßstab (Flottenvergleich)'],
    ] as const) {
      const b = h('button', { class: 'btn', 'data-mode': m, onclick: () => this.setMode(m) }, label);
      this.modeButtons.set(m, b);
      modeRow.append(b);
    }
    this.listEl = h('div', { class: 'list', 'data-testid': 'ship-list' });
    this.detailEl = h('div', { 'data-testid': 'ship-details' });
    panel.append(
      h('h2', {}, 'Schiffskatalog'),
      h('p', {}, `${catalog.length} Schiffe: drei manuell definierte Vorlagen und je zwei prozedural erzeugte Schiffe pro Rolle. Mausrad zoomt, Ziehen verschiebt, Klick wählt ein Schiff.`),
      modeRow,
      h(
        'div',
        { class: 'grid2' },
        field(
          'Rolle',
          select([{ value: 'all', label: 'Alle Rollen' }, ...SHIP_ROLES.map((r) => ({ value: r, label: ROLE_INFO[r].label }))], this.roleFilter as string, (v) => {
            this.roleFilter = v as ShipRole | 'all';
            this.layout();
          }),
        ),
        field(
          'Größe',
          select([{ value: 'all', label: 'Alle Größen' }, ...SIZE_CLASSES.map((s) => ({ value: s, label: s }))], this.sizeFilter as string, (v) => {
            this.sizeFilter = v as SizeClass | 'all';
            this.layout();
          }),
        ),
      ),
      this.detailEl,
      h('h3', {}, 'Schiffe'),
      this.listEl,
    );
  }

  private filtered(): ShipTemplate[] {
    return this.ctx.catalog.filter(
      (t) => (this.roleFilter === 'all' || t.definition.role === this.roleFilter) && (this.sizeFilter === 'all' || t.definition.sizeClass === this.sizeFilter),
    );
  }

  setMode(mode: Mode): void {
    this.mode = mode;
    this.layout();
  }

  private layout(): void {
    this.renderer.clear();
    for (const it of this.items) it.label.remove();
    this.items = [];
    for (const [m, b] of this.modeButtons) b.classList.toggle('primary', m === this.mode);
    const list = this.filtered();
    const scaleMode = this.mode === 'scale';
    this.renderer.forceLod = scaleMode ? null : 'vector';
    this.renderer.culling = scaleMode;
    const ordered = scaleMode ? [...list].sort((a, b) => a.definition.dimensions.length - b.definition.dimensions.length) : list;
    let cursor = 0;
    let maxH = 1;
    ordered.forEach((t, i) => {
      const d = t.definition;
      const b = d.visual.bounds;
      const view = this.renderer.addStatic({ id: t.id, definition: d, placements: composeShipVisual(d, t.loadout, this.ctx.registry), palette: t.palette });
      let cx: number;
      let cy: number;
      let r: number;
      let labelY: number;
      if (scaleMode) {
        // Nose up, tails on a common baseline at y = 0, ordered by length.
        const w = b.maxY - b.minY;
        view.rotation = -Math.PI / 2;
        view.position.set(cursor - b.minY, b.minX);
        cx = cursor + w / 2;
        cy = -(b.maxX - b.minX) / 2;
        r = Math.max(w, b.maxX - b.minX) / 2;
        labelY = 0;
        cursor += w + Math.max(4, w * 0.35);
        maxH = Math.max(maxH, b.maxX - b.minX);
      } else {
        const col = i % COLS;
        const row = Math.floor(i / COLS);
        const s = (CELL * 0.82) / Math.max(b.maxX - b.minX, (b.maxY - b.minY) * 1.4);
        view.scale.set(s);
        view.pivot.set((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2);
        cx = col * CELL;
        cy = row * CELL;
        view.position.set(cx, cy);
        r = CELL * 0.42;
        labelY = cy + CELL * 0.33;
      }
      const label = h('div', { class: 'label', 'data-ship': t.id }, t.name, h('br'), h('small', {}, templateSubtitle(t)));
      this.ctx.labels.append(label);
      this.items.push({ template: t, view, label, cx, cy, r, labelY });
    });
    const cam = this.ctx.camera;
    if (scaleMode) {
      cam.x = cursor / 2;
      cam.y = -maxH / 2;
      cam.fit(cursor, maxH * 1.25, 0.9);
    } else {
      const rows = Math.max(1, Math.ceil(ordered.length / COLS));
      const cols = Math.min(COLS, Math.max(1, ordered.length));
      cam.x = ((cols - 1) * CELL) / 2;
      cam.y = ((rows - 1) * CELL) / 2;
      cam.fit(cols * CELL, rows * CELL, 0.95);
    }
    this.renderList();
    this.renderDetails();
    this.highlight();
  }

  private renderList(): void {
    clear(this.listEl);
    for (const it of this.items) {
      const t = it.template;
      this.listEl.append(
        h(
          'button',
          { class: `item${t.id === this.selected ? ' selected' : ''}`, 'data-ship': t.id, onclick: () => this.select(t.id, true) },
          h('span', {}, t.name),
          h('span', { class: 'tag' }, t.source === 'manual' ? 'manuell' : 'prozedural'),
          h('span', { class: 'meta' }, templateSubtitle(t)),
        ),
      );
    }
  }

  private pick(x: number, y: number): void {
    let best: Item | null = null;
    let bestD = Infinity;
    for (const it of this.items) {
      const d = Math.hypot(x - it.cx, y - it.cy);
      if (d < it.r && d < bestD) {
        best = it;
        bestD = d;
      }
    }
    this.select(best?.template.id ?? null, false);
  }

  select(id: string | null, focus: boolean): void {
    this.selected = id;
    this.renderList();
    this.renderDetails();
    this.highlight();
    const it = this.items.find((i) => i.template.id === id);
    if (it && focus) {
      this.ctx.camera.x = it.cx;
      this.ctx.camera.y = it.cy;
      if (this.mode === 'scale') this.ctx.camera.zoom = Math.max(this.ctx.camera.zoom, 160 / (it.r * 2));
    }
  }

  private highlight(): void {
    for (const it of this.items) {
      const g = it.view.overlay;
      g.clear();
      it.label.classList.toggle('selected', it.template.id === this.selected);
      if (it.template.id !== this.selected) continue;
      const b = it.template.definition.visual.bounds;
      const pad = Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.06;
      g.roundRect(b.minX - pad, b.minY - pad, b.maxX - b.minX + pad * 2, b.maxY - b.minY + pad * 2, pad).stroke({ color: 0xffd24a, width: pad * 0.35, alpha: 0.9 });
    }
  }

  private renderDetails(): void {
    clear(this.detailEl);
    const t = this.ctx.catalog.find((x) => x.id === this.selected);
    if (!t) return;
    const ship = ShipController.fromTemplate(t, { registry: this.ctx.registry, library: this.ctx.library });
    const d = t.definition;
    const ext = d.slots.filter((s) => s.external).length;
    const gen = d.generator;
    this.detailEl.append(
      h('h3', {}, 'Auswahl'),
      h('h2', { 'data-testid': 'selected-name' }, t.name),
      h('p', {}, `${templateSubtitle(t)} · ${familyName(t)} · Lackierung „${t.palette.name}“`),
      t.description ? h('p', {}, t.description) : '',
      statsTable([
        ['Abmessungen', `${fmt(d.dimensions.length, 1)} × ${fmt(d.dimensions.width, 1)} m`],
        ['Slots (extern / intern)', `${ext} / ${d.slots.length - ext}`],
        ['Module', String(ship.moduleList().length)],
        ['Herkunft', gen ? `Generator v${gen.version}, Seed „${gen.seed}“` : 'manuell'],
        ...statRows(ship.stats).map(([k, v]) => [k, v] as const),
      ]),
      ship.warnings.length ? h('p', { class: 'msg err' }, ship.warnings.join(' · ')) : '',
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'btn primary', onclick: () => this.ctx.navigate('ausruestung', { template: t.id }) }, 'Ausrüsten'),
        h('button', { class: 'btn', onclick: () => this.ctx.navigate('testflug', { template: t.id }) }, 'Testflug'),
        gen
          ? h(
              'button',
              {
                class: 'btn',
                onclick: () =>
                  this.ctx.navigate('generator', {
                    seed: gen.seed,
                    role: d.role,
                    size: d.sizeClass,
                    family: d.manufacturer,
                    hullShape: String(gen.options['hullShape'] ?? 'auto'),
                    palette: t.palette.id,
                  }),
              },
              'Im Generator öffnen',
            )
          : null,
      ),
    );
    ship.dispose();
  }

  frame(dt: number): void {
    const cam = this.ctx.camera;
    this.renderer.update(cam, dt);
    for (const it of this.items) {
      const p = cam.worldToScreen(it.cx, it.labelY);
      const big = this.mode === 'grid' ? cam.zoom * CELL > 90 : it.r * 2 * cam.zoom > 36;
      const visible = big && p.x > -100 && p.x < cam.width + 100 && p.y > -40 && p.y < cam.height + 40;
      it.label.style.display = visible ? '' : 'none';
      if (visible) it.label.style.transform = `translate(${p.x}px, ${p.y + 4}px) translate(-50%, 0)`;
    }
    this.updateScalebar();
  }

  private updateScalebar(): void {
    if (this.mode !== 'scale') {
      this.scalebar.style.display = 'none';
      return;
    }
    const cam = this.ctx.camera;
    const raw = 140 / cam.zoom;
    const p = 10 ** Math.floor(Math.log10(raw));
    const n = raw / p >= 5 ? 5 * p : raw / p >= 2 ? 2 * p : p;
    this.scalebar.style.display = '';
    this.scalebar.replaceChildren(h('div', { style: `width:${(n * cam.zoom).toFixed(0)}px` }), `${fmt(n)} m`);
  }

  leave(): void {
    this.renderer.destroy();
    this.items = [];
    this.modeButtons.clear();
  }

  api(): Record<string, unknown> {
    return {
      count: () => this.items.length,
      mode: () => this.mode,
      setMode: (m: Mode) => this.setMode(m),
      select: (id: string) => this.select(id, true),
      selected: () => this.selected,
      stats: () => this.renderer.stats,
    };
  }
}
