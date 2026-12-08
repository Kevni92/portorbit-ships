import type { ModulePowerEvent } from '../events/events';
import type { InstalledModule } from './EquipmentSystem';
import { runtimeOf, type ShipContext } from './context';

/**
 * Current power demand of a module in MW. Consumers only draw what their current
 * activity requires, e.g. shields draw full power only while recharging.
 */
export function moduleDemand(ctx: ShipContext, m: InstalledModule): number {
  const st = ctx.state;
  const rt = st.modules[m.slot.id];
  const draw = m.def.powerDraw;
  switch (m.def.type) {
    case 'engine':
      return draw * Math.max(0.1, st.propulsion.main);
    case 'thruster':
      return draw * Math.max(0.05, st.propulsion.thrusters[m.slot.id] ?? 0);
    case 'shieldGenerator':
      return st.shield < ctx.stats.maxShield - 1e-6 ? draw : draw * 0.2;
    case 'hyperdrive':
      return st.hyperjump.phase === 'idle' ? draw * 0.02 : draw;
    case 'miningLaser':
      return rt?.active ? draw : draw * 0.05;
    case 'repairSystem':
      return st.hull < ctx.stats.maxHull - 1e-6 ? draw : draw * 0.1;
    default:
      return draw;
  }
}

/**
 * Energy distribution with priorities: reactors produce power, storage buffers deficits
 * and, when both are exhausted, consumers with the highest priority number are shed
 * first. Shed modules return automatically once enough power is available again.
 */
export class EnergySystem {
  private shed = new Set<string>();
  /** Power that was actually consumed in the last tick (MW). */
  lastConsumption = 0;
  lastProduction = 0;

  update(ctx: ShipContext, dt: number): void {
    const st = ctx.state;
    let production = 0;
    const consumers: { m: InstalledModule; draw: number; order: number }[] = [];
    let order = 0;
    for (const m of ctx.modules.values()) {
      order++;
      const usable = m.data.enabled && m.data.condition > 0 && !st.destroyed;
      if (m.def.type === 'reactor') {
        if (usable) production += (m.def.stats.powerOutput ?? 0) * m.data.condition;
        this.setPowered(ctx, m, usable, usable ? this.onlineReason(m) : m.data.condition <= 0 ? 'damaged' : 'disabled');
        continue;
      }
      if (!usable) {
        this.setPowered(ctx, m, false, m.data.condition <= 0 ? 'damaged' : 'disabled');
        continue;
      }
      if (m.def.powerDraw <= 0) {
        this.setPowered(ctx, m, true, this.onlineReason(m));
        continue;
      }
      consumers.push({ m, draw: moduleDemand(ctx, m), order });
    }
    consumers.sort((a, b) => a.m.data.priority - b.m.data.priority || a.order - b.order);

    const budget = production + st.energy / Math.max(dt, 1e-6);
    let used = 0;
    let wanted = 0;
    const shedNow = new Set<string>();
    for (const c of consumers) {
      wanted += c.draw;
      if (used + c.draw <= budget + 1e-9) {
        used += c.draw;
        this.setPowered(ctx, c.m, true, this.onlineReason(c.m));
      } else {
        shedNow.add(c.m.slot.id);
        this.setPowered(ctx, c.m, false, 'shortage');
      }
    }
    st.energy = Math.min(ctx.stats.energyCapacity, Math.max(0, st.energy + (production - used) * dt));
    this.lastConsumption = used;
    this.lastProduction = production;

    const changed = shedNow.size !== this.shed.size || [...shedNow].some((s) => !this.shed.has(s));
    this.shed = shedNow;
    if (changed && shedNow.size > 0) {
      ctx.emit({ type: 'energyShortage', shipId: ctx.id, time: st.time, deficit: Math.max(0, wanted - production), shedSlots: [...shedNow] });
    }
  }

  get shedSlots(): ReadonlySet<string> {
    return this.shed;
  }

  /** 'restored' only after an energy shortage, 'online' for the first activation or re-enabling. */
  private onlineReason(m: InstalledModule): ModulePowerEvent['reason'] {
    return this.shed.has(m.slot.id) ? 'restored' : 'online';
  }

  private setPowered(ctx: ShipContext, m: InstalledModule, powered: boolean, reason: ModulePowerEvent['reason']): void {
    const rt = runtimeOf(ctx, m.slot.id);
    if (rt.powered === powered) return;
    rt.powered = powered;
    if (!powered) rt.active = m.def.type === 'miningLaser' ? rt.active : false;
    ctx.emit({ type: 'modulePowerChanged', shipId: ctx.id, time: ctx.state.time, slotId: m.slot.id, powered, reason });
  }
}
