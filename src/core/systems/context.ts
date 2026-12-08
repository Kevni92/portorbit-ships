import type { ComponentLibrary } from '../components/ComponentLibrary';
import type { ShipEventMap } from '../events/events';
import type { ModuleRuntimeState } from '../model/module';
import type { ShipDefinition, ShipRuntimeState, ShipStats } from '../model/ship';
import type { InstalledModule } from './EquipmentSystem';

/** Everything a system needs to operate on one ship. Implemented by ShipController. */
export interface ShipContext {
  readonly id: string;
  readonly definition: ShipDefinition;
  readonly state: ShipRuntimeState;
  readonly stats: ShipStats;
  readonly library: ComponentLibrary;
  /** Installed modules by slot id. */
  readonly modules: ReadonlyMap<string, InstalledModule>;
  emit<K extends keyof ShipEventMap>(event: ShipEventMap[K]): void;
  /** Marks derived stats as outdated (cargo mass, module condition, ...). */
  invalidateStats(): void;
}

export function runtimeOf(ctx: ShipContext, slotId: string): ModuleRuntimeState {
  let rt = ctx.state.modules[slotId];
  if (!rt) {
    rt = { powered: false, cooldown: 0, active: false };
    ctx.state.modules[slotId] = rt;
  }
  return rt;
}

/** True when the module may work right now (enabled, intact and supplied with energy). */
export function isOperational(ctx: ShipContext, m: InstalledModule): boolean {
  return m.data.enabled && m.data.condition > 0 && (ctx.state.modules[m.slot.id]?.powered ?? false);
}
