import {
  composeShipVisual,
  DESIGN_FAMILIES,
  DESIGN_FAMILY_IDS,
  type GeneratorOptions,
  HULL_SHAPES,
  type LoadoutMode,
  PALETTES,
  parseSave,
  ROLE_INFO,
  SerializationError,
  serializeRecipe,
  serializeShip,
  serializeTemplate,
  SHIP_ROLES,
  ShipController,
  type ShipTemplate,
  SIZE_CLASSES,
} from '../../../src/core';
import { ShipRenderer } from '../../../src/pixi';
import { type DemoContext, downloadText, enablePanZoom, type Section, statRows, templateSubtitle } from '../context';
import { clear, field, fmt, h, Message, select, statsTable } from '../ui';

type ExportKind = 'recipe' | 'template' | 'ship';

const HULL_LABELS: Record<string, string> = { auto: 'Automatisch', slim: 'Schlank', standard: 'Standard', broad: 'Breit', wedge: 'Keil', block: 'Block' };
const LOADOUT_LABELS: Record<LoadoutMode, string> = { standard: 'Standard', random: 'Zufällig', empty: 'Leer' };

/** Procedural generator UI with deterministic seeds and JSON round trip. */
export class GeneratorSection implements Section {
  readonly id = 'generator';
  readonly title = 'Generator';
  private ctx!: DemoContext;
  private renderer!: ShipRenderer;
  private options: GeneratorOptions & { seed: string } = { seed: 'nova-7', loadout: 'standard' };
  private template: ShipTemplate | null = null;
  private exportKind: ExportKind = 'recipe';
  private readonly msg = new Message();
  private infoEl!: HTMLElement;
  private textarea!: HTMLTextAreaElement;
  private form!: HTMLElement;

  enter(ctx: DemoContext, params: Record<string, string>): void {
    this.ctx = ctx;
    this.renderer = new ShipRenderer({ library: ctx.library, renderer: ctx.app.renderer, cache: ctx.cache });
    ctx.scene.addChild(this.renderer.world);
    if (params['seed']) {
      this.options = { seed: params['seed'], loadout: 'standard' };
      for (const k of ['role', 'size', 'family', 'hullShape', 'palette'] as const) {
        const v = params[k];
        if (v) (this.options as unknown as Record<string, string>)[k] = v;
      }
    }
    this.infoEl = h('div', { 'data-testid': 'generator-info' });
    this.textarea = h('textarea', { 'data-testid': 'json', spellcheck: 'false', placeholder: 'JSON einer Vorlage, eines Rezepts oder eines Schiffs' });
    this.form = h('div');
    const fileInput = h('input', { type: 'file', accept: '.json,application/json', style: 'display:none' });
    fileInput.addEventListener('change', async () => {
      const f = fileInput.files?.[0];
      if (!f) return;
      this.textarea.value = await f.text();
      this.importJson();
      fileInput.value = '';
    });
    ctx.panel.append(
      h('h2', {}, 'Generator'),
      h('p', {}, 'Gleicher Seed und gleiche Optionen ergeben immer dasselbe Schiff. Leere Felder werden aus dem Seed abgeleitet.'),
      this.form,
      this.msg.el,
      this.infoEl,
      h('h3', {}, 'Export / Import'),
      h(
        'div',
        { class: 'row' },
        select(
          [
            { value: 'recipe', label: 'Rezept (Seed + Optionen)' },
            { value: 'template', label: 'Vorlage (vollständig)' },
            { value: 'ship', label: 'Schiffsinstanz (mit Zustand)' },
          ],
          this.exportKind,
          (v) => (this.exportKind = v as ExportKind),
          { 'data-testid': 'export-kind' },
        ),
        h('button', { class: 'btn', 'data-testid': 'export', onclick: () => this.exportJson() }, 'Exportieren'),
        h('button', { class: 'btn', onclick: () => this.download() }, 'Herunterladen'),
      ),
      this.textarea,
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'btn primary', 'data-testid': 'import', onclick: () => this.importJson() }, 'Importieren'),
        h('button', { class: 'btn', onclick: () => fileInput.click() }, 'Datei laden …'),
        fileInput,
      ),
    );
    this.renderForm();
    enablePanZoom(ctx, { minZoom: 0.02, maxZoom: 80 });
    this.generate();
  }

  private renderForm(): void {
    clear(this.form);
    const o = this.options;
    const seed = h('input', { type: 'text', value: o.seed, 'data-testid': 'seed' });
    seed.addEventListener('change', () => {
      o.seed = seed.value.trim() || 'seed';
      this.generate();
    });
    const set = (k: keyof GeneratorOptions) => (v: string) => {
      const bag = o as unknown as Record<string, unknown>;
      if (v === 'auto') delete bag[k];
      else bag[k] = v;
      this.generate();
    };
    this.form.append(
      h(
        'div',
        { class: 'row' },
        field('Seed', seed),
        h('button', { class: 'btn', style: 'align-self:flex-end', 'data-testid': 'random-seed', onclick: () => this.randomSeed() }, 'Zufälliger Seed'),
      ),
      h(
        'div',
        { class: 'grid2' },
        field('Rolle', select([{ value: 'auto', label: 'Aus Seed' }, ...SHIP_ROLES.map((r) => ({ value: r, label: ROLE_INFO[r].label }))], o.role ?? 'auto', set('role'), { 'data-testid': 'role' })),
        field('Größe', select([{ value: 'auto', label: 'Aus Seed' }, ...SIZE_CLASSES.map((s) => ({ value: s, label: s }))], o.size ?? 'auto', set('size'), { 'data-testid': 'size' })),
        field('Designfamilie', select([{ value: 'auto', label: 'Aus Seed' }, ...DESIGN_FAMILY_IDS.map((f) => ({ value: f, label: DESIGN_FAMILIES[f].name }))], o.family ?? 'auto', set('family'))),
        field('Rumpfform', select(['auto', ...HULL_SHAPES].map((s) => ({ value: s, label: HULL_LABELS[s] ?? s })), o.hullShape ?? 'auto', set('hullShape'))),
        field('Lackierung', select([{ value: 'auto', label: 'Aus Familie' }, ...PALETTES.map((p) => ({ value: p.id, label: p.name }))], o.palette ?? 'auto', set('palette'))),
        field('Ausrüstung', select((['standard', 'random', 'empty'] as const).map((m) => ({ value: m, label: LOADOUT_LABELS[m] })), o.loadout ?? 'standard', set('loadout'))),
      ),
    );
  }

  private randomSeed(): void {
    const words = ['nova', 'orion', 'vega', 'kestrel', 'atlas', 'lyra', 'draco', 'cygnus', 'rigel', 'hydra'];
    this.options.seed = `${words[Math.floor(Math.random() * words.length)]}-${Math.floor(Math.random() * 9000 + 1000)}`;
    this.renderForm();
    this.generate();
  }

  generate(): ShipTemplate {
    const t0 = performance.now();
    const t = this.ctx.generator.generate(this.options);
    const ms = performance.now() - t0;
    this.show(t, `Erzeugt in ${fmt(ms, 1)} ms.`);
    return t;
  }

  private show(t: ShipTemplate, note: string): void {
    this.template = t;
    this.renderer.clear();
    this.renderer.addStatic({ id: t.id, definition: t.definition, placements: composeShipVisual(t.definition, t.loadout, this.ctx.registry), palette: t.palette });
    const b = t.definition.visual.bounds;
    const cam = this.ctx.camera;
    cam.x = (b.minX + b.maxX) / 2;
    cam.y = (b.minY + b.maxY) / 2;
    cam.fit((b.maxX - b.minX) * 1.1, (b.maxY - b.minY) * 1.3, 0.9);
    const ship = ShipController.fromTemplate(t, { registry: this.ctx.registry, library: this.ctx.library });
    const d = t.definition;
    const gen = d.generator;
    clear(this.infoEl);
    this.infoEl.append(
      h('h3', {}, 'Ergebnis'),
      h('h2', { 'data-testid': 'generated-name' }, t.name),
      h('p', {}, `${templateSubtitle(t)} · ${DESIGN_FAMILIES[d.manufacturer].name} · ${note}`),
      statsTable([
        ['Definitions-ID', d.id],
        ['Seed', gen?.seed ?? '–'],
        ['Rumpfform', HULL_LABELS[String(gen?.options['hullShape'] ?? '')] ?? '–'],
        ['Abmessungen', `${fmt(d.dimensions.length, 1)} × ${fmt(d.dimensions.width, 1)} m`],
        ['Slots', `${d.slots.length} (${d.slots.filter((s) => s.external).length} extern)`],
        ['Module', String(Object.keys(t.loadout).length)],
        ...statRows(ship.stats)
          .filter(([, , k]) => ['mass', 'maxHull', 'maxShield', 'energyProduction', 'maxSpeed', 'cargoCapacity', 'hyperRange'].includes(k))
          .map(([k, v]) => [k, v] as const),
      ]),
      ship.warnings.length ? h('p', { class: 'msg err' }, ship.warnings.join(' · ')) : '',
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'btn', onclick: () => this.handOver('ausruestung') }, 'Ausrüsten'),
        h('button', { class: 'btn', onclick: () => this.handOver('testflug') }, 'Testflug'),
      ),
    );
    ship.dispose();
  }

  private handOver(section: string): void {
    if (!this.template) return;
    this.ctx.shared.template = this.template;
    this.ctx.navigate(section, { template: this.template.id });
  }

  exportJson(): string {
    if (!this.template) return '';
    const t = this.template;
    let json: string;
    if (this.exportKind === 'recipe' && t.definition.generator) json = serializeRecipe(t, true);
    else if (this.exportKind === 'ship') {
      const ship = ShipController.fromTemplate(t, { registry: this.ctx.registry, library: this.ctx.library });
      json = serializeShip(ship.toData(), true);
      ship.dispose();
    } else json = serializeTemplate(t, true);
    this.textarea.value = json;
    this.msg.show('ok', `Exportiert: ${fmt(json.length / 1024, 1)} KB (${this.exportKind === 'recipe' ? 'Rezept' : this.exportKind === 'ship' ? 'Schiff' : 'Vorlage'}).`);
    return json;
  }

  private download(): void {
    const json = this.exportJson();
    if (json) downloadText(`${this.template?.name.replace(/\s+/g, '_') ?? 'schiff'}.${this.exportKind}.json`, json);
  }

  importJson(json = this.textarea.value): { ok: boolean; problems: string[] } {
    try {
      const parsed = parseSave(json, { registry: this.ctx.registry, generator: this.ctx.generator });
      let t: ShipTemplate;
      if (parsed.kind === 'ship') {
        const s = parsed.ship;
        t = { id: s.templateId ?? `import-${s.id}`, name: s.name, definition: s.definition, palette: s.palette, loadout: Object.fromEntries(s.modules.map((m) => [m.slotId, m.definitionId])), source: s.definition.generator ? 'procedural' : 'manual' };
      } else t = parsed.template;
      this.show(t, parsed.kind === 'recipe' ? 'Aus Rezept neu erzeugt.' : parsed.kind === 'ship' ? 'Schiffsinstanz importiert.' : 'Vorlage importiert.');
      const gen = t.definition.generator;
      if (parsed.kind === 'recipe' && gen) {
        this.options = { seed: gen.seed, loadout: 'standard' };
        for (const [k, v] of Object.entries(gen.options)) if (v !== undefined) (this.options as unknown as Record<string, unknown>)[k] = v;
        this.options.palette = t.palette.id;
        this.renderForm();
      }
      this.msg.show('ok', `Import erfolgreich: ${t.name}.`);
      return { ok: true, problems: [] };
    } catch (e) {
      const problems = e instanceof SerializationError ? e.problems : [(e as Error).message];
      this.msg.show('err', 'Import fehlgeschlagen:', problems);
      return { ok: false, problems };
    }
  }

  frame(dt: number): void {
    this.renderer.update(this.ctx.camera, dt);
  }

  leave(): void {
    this.renderer.destroy();
  }

  api(): Record<string, unknown> {
    return {
      template: () => this.template,
      setOptions: (o: GeneratorOptions & { seed: string }) => {
        this.options = { loadout: 'standard', ...o };
        this.renderForm();
        return this.generate();
      },
      exportJson: (kind: ExportKind) => {
        this.exportKind = kind;
        return this.exportJson();
      },
      importJson: (json: string) => this.importJson(json),
      stats: () => this.renderer.stats,
    };
  }
}
