import type { ModuleDefinition, ModuleType, SlotKind } from '../model/module';
import { SLOT_ACCEPTS } from '../model/module';
import type { SizeClass } from '../model/size';

export interface ModuleFilter {
  type?: ModuleType | readonly ModuleType[];
  size?: SizeClass;
  external?: boolean;
  slotKind?: SlotKind;
  tag?: string;
}

/**
 * Registry of module definitions. Instances are independent; games can create
 * several registries (e.g. per mod or per faction) without global state.
 */
export class ModuleRegistry {
  private readonly defs = new Map<string, ModuleDefinition>();
  readonly slotAccepts: Record<SlotKind, ModuleType[]>;

  constructor(definitions: Iterable<ModuleDefinition> = [], slotAccepts: Partial<Record<SlotKind, readonly ModuleType[]>> = {}) {
    this.slotAccepts = Object.fromEntries(
      (Object.keys(SLOT_ACCEPTS) as SlotKind[]).map((k) => [k, [...(slotAccepts[k] ?? SLOT_ACCEPTS[k])]]),
    ) as Record<SlotKind, ModuleType[]>;
    for (const d of definitions) this.register(d);
  }

  register(def: ModuleDefinition): this {
    validateModuleDefinition(def);
    this.defs.set(def.id, Object.freeze({ ...def, stats: Object.freeze({ ...def.stats }) }) as ModuleDefinition);
    return this;
  }

  has(id: string): boolean {
    return this.defs.has(id);
  }

  get(id: string): ModuleDefinition | undefined {
    return this.defs.get(id);
  }

  require(id: string): ModuleDefinition {
    const def = this.defs.get(id);
    if (!def) throw new Error(`Unknown module definition "${id}"`);
    return def;
  }

  list(filter: ModuleFilter = {}): ModuleDefinition[] {
    const types = filter.type === undefined ? undefined : Array.isArray(filter.type) ? filter.type : [filter.type];
    const accepted = filter.slotKind ? this.slotAccepts[filter.slotKind] : undefined;
    const out: ModuleDefinition[] = [];
    for (const d of this.defs.values()) {
      if (types && !types.includes(d.type)) continue;
      if (filter.size && d.size !== filter.size) continue;
      if (filter.external !== undefined && d.external !== filter.external) continue;
      if (accepted && !accepted.includes(d.type)) continue;
      if (filter.tag && !d.tags?.includes(filter.tag)) continue;
      out.push(d);
    }
    return out;
  }

  get size(): number {
    return this.defs.size;
  }

  [Symbol.iterator](): IterableIterator<ModuleDefinition> {
    return this.defs.values();
  }
}

export function validateModuleDefinition(def: ModuleDefinition): void {
  const problems: string[] = [];
  if (!def.id) problems.push('id missing');
  if (!def.name) problems.push('name missing');
  if (!['S', 'M', 'L', 'H'].includes(def.size)) problems.push(`invalid size ${String(def.size)}`);
  if (!(def.mass >= 0)) problems.push('mass must be >= 0');
  if (!(def.price >= 0)) problems.push('price must be >= 0');
  if (!(def.powerDraw >= 0)) problems.push('powerDraw must be >= 0');
  if (problems.length) throw new Error(`Invalid module definition "${def.id}": ${problems.join(', ')}`);
}
