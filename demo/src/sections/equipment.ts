import {
  cargoMass,
  computeStats,
  type InstalledModule,
  type ModuleDefinition,
  type ModuleSlot,
  type ShipStats,
  ShipController,
  type ShipInstanceData,
  type ShipTemplate,
  type SlotKind,
  WEAPON_TYPES,
  worldToLocal,
} from '../../../src/core';
import { ShipRenderer, type ShipView } from '../../../src/pixi';
import { type DemoContext, enablePanZoom, pointerWorld, type Section, statRows, templateSubtitle } from '../context';
import { checkbox, clear, type Delta, field, fmt, h, Message, pct, select, statsTable } from '../ui';
import { MODULE_TYPE_LABELS } from './modules';

export const SLOT_KIND_LABELS: Record<SlotKind, string> = {
  engine: 'Triebwerk',
  thruster: 'Manövrierdüse',
  weapon: 'Waffe (fest)',
  turret: 'Geschützturm',
  utility: 'Utility',
  hangar: 'Hangar',
  internal: 'Intern',
};

const SLOT_RADIUS = { S: 0.9, M: 2.1, L: 5, H: 12 } as const;

export class EquipmentSection implements Section {
  readonly id = 'ausruestung';
  readonly title = 'Ausrüstung';
  private ctx!: DemoContext;
  private renderer!: ShipRenderer;
  private ship!: ShipController;
  private view!: ShipView;
  private templateId = '';
  private saved: { templateId: string; data: ShipInstanceData } | null = null;
  private selectedSlot: string | null = null;
  private hoveredSlot: string | null = null;
  private previewModule: string | null = null;
  private showAll = false;
  private readonly msg = new Message();
  private slotsEl!: HTMLElement;
  private slotEl!: HTMLElement;
  private statsEl!: HTMLElement;
  private shipSelect!: HTMLSelectElement;
  private tooltip!: HTMLDivElement;

  enter(ctx: DemoContext, params: Record<string, string>): void {
    this.ctx = ctx;
    this.renderer = new ShipRenderer({ library: ctx.library, renderer: ctx.app.renderer, cache: ctx.cache, forceLod: 'vector' });
    ctx.scene.addChild(this.renderer.world);
    this.tooltip = h('div', { class: 'label', style: 'display:none' });
    ctx.labels.append(this.tooltip);
    this.buildPanel();
    const requested = params['template'];
    if (params['ship'] === 'shared' && ctx.shared.ship) this.loadData(ctx.shared.ship, ctx.shared.ship.templateId ?? '');
    else if (requested) this.loadTemplate(requested);
    else if (this.saved) this.loadData(this.saved.data, this.saved.templateId);
    else this.loadTemplate(ctx.catalog[0]?.id ?? '');
    enablePanZoom(ctx, { minZoom: 0.05, maxZoom: 80, onClick: (x, y) => this.pickSlot(x, y, true) });
  }

  private templates(): ShipTemplate[] {
    const list = [...this.ctx.catalog];
    const shared = this.ctx.shared.template;
    if (shared && !list.some((t) => t.id === shared.id)) list.unshift(shared);
    return list;
  }

  private buildPanel(): void {
    this.slotsEl = h('div', { class: 'list', 'data-testid': 'slot-list' });
    this.slotEl = h('div', { 'data-testid': 'slot-details' });
    this.statsEl = h('div', { 'data-testid': 'ship-stats' });
    this.shipSelect = select(
      this.templates().map((t) => ({ value: t.id, label: `${t.name} (${t.definition.sizeClass})` })),
      this.templateId,
      (v) => this.loadTemplate(v),
      { 'data-testid': 'ship-select' },
    );
    this.ctx.panel.append(
      h('h2', {}, 'Ausrüstung'),
      h('p', {}, 'Slot im Bild oder in der Liste wählen, dann ein Modul einbauen. Nicht passende Module zeigen den Grund der Ablehnung. Die Türme folgen dem Mauszeiger.'),
      field('Schiff', this.shipSelect),
      this.msg.el,
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'btn', onclick: () => this.resetLoadout() }, 'Standardausrüstung'),
        h('button', { class: 'btn', onclick: () => this.stripAll() }, 'Alles ausbauen'),
        h('button', { class: 'btn', onclick: () => this.repair() }, 'Reparieren'),
        h('button', { class: 'btn primary', onclick: () => this.testFlight() }, 'Testflug'),
      ),
      this.slotEl,
      h('h3', {}, 'Werte'),
      this.statsEl,
      h('h3', {}, 'Slots'),
      this.slotsEl,
    );
  }

  private loadTemplate(id: string): void {
    const t = this.templates().find((x) => x.id === id) ?? this.ctx.catalog[0];
    if (!t) return;
    this.setShip(ShipController.fromTemplate(t, { registry: this.ctx.registry, library: this.ctx.library }), t.id);
    this.msg.show('info', `${t.name} geladen – ${templateSubtitle(t)}.`);
  }

  private loadData(data: ShipInstanceData, templateId: string): void {
    this.setShip(ShipController.fromData(data, { registry: this.ctx.registry, library: this.ctx.library }), templateId);
    this.msg.clear();
  }

  private setShip(ship: ShipController, templateId: string): void {
    if (this.ship) {
      this.renderer.remove(this.ship.id);
      this.ship.dispose();
    }
    this.ship = ship;
    ship.state.position = { x: 0, y: 0 };
    ship.state.velocity = { x: 0, y: 0 };
    ship.state.angle = 0;
    ship.state.angularVelocity = 0;
    this.templateId = templateId;
    if (this.shipSelect && [...this.shipSelect.options].some((o) => o.value === templateId)) this.shipSelect.value = templateId;
    this.view = this.renderer.add(ship);
    this.selectedSlot = null;
    this.previewModule = null;
    const b = ship.definition.visual.bounds;
    const cam = this.ctx.camera;
    cam.x = (b.minX + b.maxX) / 2;
    cam.y = (b.minY + b.maxY) / 2;
    cam.fit((b.maxX - b.minX) * 1.15, (b.maxY - b.minY) * 1.3, 0.9);
    ship.events.on('equipmentChanged', () => this.renderAll());
    this.renderAll();
  }

  private renderAll(): void {
    this.renderSlots();
    this.renderSlot();
    this.renderStats();
  }

  private renderSlots(): void {
    clear(this.slotsEl);
    const slots = [...this.ship.definition.slots].sort((a, b) => Number(b.external) - Number(a.external));
    for (const s of slots) {
      const m = this.ship.getModule(s.id);
      const flags: string[] = [];
      if (m && !m.data.enabled) flags.push('aus');
      if (m && m.data.condition < 1) flags.push(pct(m.data.condition));
      if (m && this.ship.state.modules[s.id] && !this.ship.state.modules[s.id]?.powered && m.data.enabled) flags.push('ohne Energie');
      this.slotsEl.append(
        h(
          'button',
          { class: `item${s.id === this.selectedSlot ? ' selected' : ''}`, 'data-slot': s.id, onclick: () => this.selectSlot(s.id) },
          h('span', {}, `${s.label ?? s.id}`),
          h('span', { class: `tag${s.external ? ' ext' : ''}` }, `${SLOT_KIND_LABELS[s.kind]} ${s.size}`),
          h('span', { class: 'meta' }, m ? `${m.def.name}${flags.length ? ` · ${flags.join(' · ')}` : ''}` : 'leer'),
        ),
      );
    }
  }

  selectSlot(id: string | null): void {
    this.selectedSlot = id;
    this.previewModule = null;
    this.renderSlots();
    this.renderSlot();
    this.renderStats();
  }

  private renderSlot(): void {
    clear(this.slotEl);
    const slot = this.ship.definition.slots.find((s) => s.id === this.selectedSlot);
    if (!slot) return;
    const ship = this.ship;
    const m = ship.getModule(slot.id);
    this.slotEl.append(
      h('h3', {}, 'Slot'),
      h('h2', { 'data-testid': 'slot-title' }, `${slot.label ?? slot.id} · ${SLOT_KIND_LABELS[slot.kind]} ${slot.size}`),
      h('p', {}, `${slot.external ? 'Extern' : 'Intern'} · Position ${fmt(slot.x, 1)} / ${fmt(slot.y, 1)} m${slot.arc ? ` · Schwenkbereich ±${fmt((slot.arc * 180) / Math.PI)}°` : ''}${slot.mirrorOf ? ` · gespiegelt zu ${slot.mirrorOf}` : ''}`),
    );
    if (m) {
      const controls = h('div', { class: 'grid2' });
      controls.append(
        checkbox('Aktiv', m.data.enabled, (v) => {
          ship.setModuleEnabled(slot.id, v);
          this.renderAll();
        }),
        field(
          'Priorität (Energie)',
          h('input', {
            type: 'number',
            min: 0,
            max: 9,
            value: m.data.priority,
            onchange: (e: Event) => {
              ship.setModulePriority(slot.id, Number((e.target as HTMLInputElement).value));
              this.renderStats();
            },
          }),
        ),
      );
      if (WEAPON_TYPES.includes(m.def.type)) {
        controls.append(
          field(
            'Feuergruppe',
            select(
              ['1', '2', '3', '4'].map((g) => ({ value: g, label: `Gruppe ${g}` })),
              String(m.data.weaponGroup ?? 1),
              (v) => ship.assignWeaponGroup(slot.id, Number(v)),
            ),
          ),
        );
      }
      const cond = h('input', { type: 'range', min: 0, max: 100, value: Math.round(m.data.condition * 100) });
      cond.addEventListener('change', () => {
        ship.setModuleCondition(slot.id, Number(cond.value) / 100);
        this.renderAll();
      });
      controls.append(field(`Zustand ${pct(m.data.condition)}`, cond));
      this.slotEl.append(
        h('p', { 'data-testid': 'installed-module' }, `Eingebaut: ${m.def.name} (${MODULE_TYPE_LABELS[m.def.type]}, ${fmt(m.def.mass, 1)} t, ${fmt(m.def.powerDraw, 1)} MW)`),
        controls,
        h('div', { class: 'row' }, h('button', { class: 'btn danger', 'data-testid': 'uninstall', onclick: () => this.uninstall(slot.id) }, 'Ausbauen')),
      );
    } else {
      this.slotEl.append(h('p', { 'data-testid': 'installed-module' }, 'Slot ist leer.'));
    }
    this.slotEl.append(
      h('h3', {}, 'Module für diesen Slot'),
      h(
        'div',
        { class: 'row' },
        checkbox('Auch Module anderer Slottypen zeigen', this.showAll, (v) => {
          this.showAll = v;
          this.renderSlot();
        }),
      ),
      this.candidateList(slot),
    );
  }

  private candidateList(slot: ModuleSlot): HTMLElement {
    const list = h('div', { class: 'list', 'data-testid': 'candidates' });
    const mods = this.showAll ? [...this.ctx.registry] : this.ctx.registry.list({ slotKind: slot.kind });
    const rows = mods.map((m) => ({ m, res: this.ship.canInstall(slot.id, m.id) }));
    rows.sort((a, b) => Number(b.res.ok) - Number(a.res.ok) || a.m.type.localeCompare(b.m.type) || a.m.id.localeCompare(b.m.id));
    const current = this.ship.getModule(slot.id)?.def.id;
    for (const { m, res } of rows) {
      const item = h(
        'div',
        { class: `item${res.ok ? '' : ' incompatible'}${m.id === current ? ' selected' : ''}`, 'data-module': m.id, 'data-compatible': String(res.ok) },
        h('span', {}, m.name),
        h('button', { class: 'btn small', disabled: !res.ok || m.id === current, onclick: () => this.install(slot.id, m.id) }, m.id === current ? 'eingebaut' : 'Einbauen'),
        h('span', { class: 'meta' }, `${MODULE_TYPE_LABELS[m.type]} ${m.size} · ${fmt(m.mass, 1)} t · ${fmt(m.powerDraw, 1)} MW · ${fmt(m.price)} Cr`),
        res.ok ? null : h('span', { class: 'reason' }, res.reason),
      );
      item.addEventListener('mouseenter', () => {
        if (!res.ok) return;
        this.previewModule = m.id;
        this.renderStats();
      });
      item.addEventListener('mouseleave', () => {
        if (this.previewModule !== m.id) return;
        this.previewModule = null;
        this.renderStats();
      });
      list.append(item);
    }
    return list;
  }

  /** Stats if `moduleId` were installed into the selected slot. */
  private previewStats(): ShipStats | null {
    if (!this.previewModule || !this.selectedSlot) return null;
    const def = this.ctx.registry.get(this.previewModule) as ModuleDefinition;
    const slot = this.ship.definition.slots.find((s) => s.id === this.selectedSlot) as ModuleSlot;
    const list: InstalledModule[] = [...this.ship.modules.values()].filter((m) => m.slot.id !== slot.id);
    list.push({ slot, def, data: { instanceId: 'preview', definitionId: def.id, slotId: slot.id, condition: 1, enabled: true, priority: def.priority } });
    return computeStats(this.ship.definition, list, cargoMass(this.ship.state.cargo));
  }

  private renderStats(): void {
    clear(this.statsEl);
    const s = this.ship.stats;
    const p = this.previewStats();
    const rows = statRows(s).map(([label, value, key, higherIsBetter]) => {
      if (!p) return [label, value] as const;
      const d = p[key] - s[key];
      if (Math.abs(d) < 1e-6) return [label, value] as const;
      const digits = Math.abs(d) < 10 ? 1 : 0;
      const delta: Delta = { text: `${d > 0 ? '+' : '−'}${fmt(Math.abs(key === 'turnRate' ? (d * 180) / Math.PI : key === 'armorRating' ? d * 100 : d), digits)}`, good: d > 0 === higherIsBetter };
      return [label, value, delta] as const;
    });
    const balance = s.energyProduction - s.energyDemand;
    this.statsEl.append(
      p ? h('p', {}, `Vorschau: ${this.ctx.registry.get(this.previewModule ?? '')?.name ?? ''}`) : '',
      statsTable(rows),
      h('p', { class: `msg ${balance >= 0 ? 'ok' : 'err'}`, 'data-testid': 'energy-balance' }, balance >= 0 ? `Energiebilanz +${fmt(balance, 1)} MW` : `Energiedefizit ${fmt(balance, 1)} MW – Module mit niedriger Priorität werden bei Volllast abgeschaltet.`),
    );
  }

  install(slotId: string, moduleId: string) {
    const r = this.ship.install(slotId, moduleId);
    const def = this.ctx.registry.get(moduleId);
    if (r.ok) this.msg.show('ok', `${def?.name ?? moduleId} eingebaut${r.replaced ? ` (ersetzt ${this.ctx.registry.get(r.replaced.definitionId)?.name ?? r.replaced.definitionId})` : ''}.`);
    else this.msg.show('err', `Einbau nicht möglich: ${r.reason}`);
    this.previewModule = null;
    this.renderAll();
    return r;
  }

  uninstall(slotId: string) {
    const r = this.ship.uninstall(slotId);
    if (r.ok) this.msg.show('ok', `${this.ctx.registry.get(r.module?.definitionId ?? '')?.name ?? 'Modul'} ausgebaut.`);
    else this.msg.show('err', `Ausbau nicht möglich: ${r.reason}`);
    this.renderAll();
    return r;
  }

  private resetLoadout(): void {
    const t = this.templates().find((x) => x.id === this.templateId);
    if (t) this.loadTemplate(t.id);
  }

  private stripAll(): void {
    const failed: string[] = [];
    for (const m of this.ship.moduleList()) {
      const r = this.ship.uninstall(m.slotId);
      if (!r.ok) failed.push(`${m.slotId}: ${r.reason}`);
    }
    if (failed.length) this.msg.show('err', 'Einige Module konnten nicht ausgebaut werden:', failed);
    else this.msg.show('ok', 'Alle Module ausgebaut.');
    this.renderAll();
  }

  private repair(): void {
    this.ship.repairModules();
    this.ship.resetResources();
    this.msg.show('ok', 'Alle Module repariert, Ressourcen aufgefüllt.');
    this.renderAll();
  }

  private testFlight(): void {
    this.ctx.shared.ship = this.ship.toData();
    this.ctx.navigate('testflug', { ship: 'shared' });
  }

  private slotAt(x: number, y: number): ModuleSlot | null {
    const local = worldToLocal({ x, y }, this.ship.state.position, this.ship.state.angle);
    let best: ModuleSlot | null = null;
    let bestD = Infinity;
    for (const s of this.ship.definition.slots) {
      if (!s.external) continue;
      const d = Math.hypot(local.x - s.x, local.y - s.y);
      if (d < Math.max(0.6, SLOT_RADIUS[s.size]) * 1.3 && d < bestD) {
        best = s;
        bestD = d;
      }
    }
    return best;
  }

  private pickSlot(x: number, y: number, select: boolean): void {
    const s = this.slotAt(x, y);
    if (select) this.selectSlot(s?.id ?? null);
  }

  frame(dt: number): void {
    const ctx = this.ctx;
    if (ctx.pointer.inside) {
      const w = pointerWorld(ctx);
      this.ship.setAim(w);
      const s = this.slotAt(w.x, w.y);
      this.hoveredSlot = s?.id ?? null;
      if (s) {
        const m = this.ship.getModule(s.id);
        this.tooltip.style.display = '';
        this.tooltip.replaceChildren(`${s.label ?? s.id} (${SLOT_KIND_LABELS[s.kind]} ${s.size})`, h('br'), h('small', {}, m ? m.def.name : 'leer'));
        this.tooltip.style.transform = `translate(${ctx.pointer.x}px, ${ctx.pointer.y + 18}px) translate(-50%, 0)`;
      } else this.tooltip.style.display = 'none';
    } else {
      this.hoveredSlot = null;
      this.tooltip.style.display = 'none';
    }
    this.ship.update(dt);
    this.ship.state.position = { x: 0, y: 0 };
    this.ship.state.velocity = { x: 0, y: 0 };
    this.view.showSlots(this.ship.definition.slots, { selected: this.selectedSlot, hovered: this.hoveredSlot });
    this.renderer.update(ctx.camera, dt);
  }

  leave(): void {
    this.saved = { templateId: this.templateId, data: this.ship.toData() };
    this.ship.dispose();
    this.renderer.destroy();
  }

  api(): Record<string, unknown> {
    return {
      ship: () => this.ship,
      slots: () => this.ship.definition.slots.map((s) => ({ id: s.id, kind: s.kind, size: s.size, external: s.external, module: this.ship.getModule(s.id)?.def.id ?? null })),
      selectSlot: (id: string) => this.selectSlot(id),
      install: (slot: string, mod: string) => this.install(slot, mod),
      uninstall: (slot: string) => this.uninstall(slot),
      canInstall: (slot: string, mod: string) => this.ship.canInstall(slot, mod),
      stats: () => ({ ...this.ship.stats }),
      load: (id: string) => this.loadTemplate(id),
    };
  }
}
