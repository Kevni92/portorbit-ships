import type { CargoItem } from '../model/ship';
import type { ShipContext } from './context';

export interface CargoResult {
  ok: boolean;
  /** Quantity actually loaded or unloaded. */
  accepted: number;
  reason?: 'capacity' | 'insufficient' | 'invalid';
}

export const usedCargoVolume = (cargo: readonly CargoItem[]): number => cargo.reduce((a, c) => a + c.quantity * c.unitVolume, 0);
export const cargoMass = (cargo: readonly CargoItem[]): number => cargo.reduce((a, c) => a + c.quantity * c.unitMass, 0);

/**
 * Loads goods into the hold. Partial loads are accepted when the hold is nearly full;
 * the remainder is reported through `cargoRejected`.
 */
export function loadCargo(ctx: ShipContext, itemId: string, quantity: number, unitVolume = 1, unitMass = 1): CargoResult {
  if (!itemId || !(quantity > 0) || !(unitVolume > 0) || !(unitMass >= 0)) return { ok: false, accepted: 0, reason: 'invalid' };
  const st = ctx.state;
  const free = Math.max(0, ctx.stats.cargoCapacity - usedCargoVolume(st.cargo));
  const fits = Math.floor(free / unitVolume + 1e-9);
  const accepted = Math.min(Math.floor(quantity), fits);
  if (accepted < quantity) {
    ctx.emit({ type: 'cargoRejected', shipId: ctx.id, time: st.time, itemId, requested: quantity, accepted, reason: 'capacity' });
  }
  if (accepted <= 0) return { ok: false, accepted: 0, reason: 'capacity' };
  let item = st.cargo.find((c) => c.itemId === itemId);
  if (!item) {
    item = { itemId, quantity: 0, unitVolume, unitMass };
    st.cargo.push(item);
  }
  item.quantity += accepted;
  ctx.invalidateStats();
  ctx.emit({ type: 'cargoChanged', shipId: ctx.id, time: st.time, itemId, delta: accepted, quantity: item.quantity, usedVolume: usedCargoVolume(st.cargo) });
  return accepted < quantity ? { ok: true, accepted, reason: 'capacity' } : { ok: true, accepted };
}

export function unloadCargo(ctx: ShipContext, itemId: string, quantity: number): CargoResult {
  const st = ctx.state;
  const item = st.cargo.find((c) => c.itemId === itemId);
  if (!(quantity > 0)) return { ok: false, accepted: 0, reason: 'invalid' };
  const available = item?.quantity ?? 0;
  const accepted = Math.min(Math.floor(quantity), available);
  if (accepted < quantity) {
    ctx.emit({ type: 'cargoRejected', shipId: ctx.id, time: st.time, itemId, requested: quantity, accepted, reason: 'insufficient' });
  }
  if (!item || accepted <= 0) return { ok: false, accepted: 0, reason: 'insufficient' };
  item.quantity -= accepted;
  if (item.quantity <= 0) st.cargo.splice(st.cargo.indexOf(item), 1);
  ctx.invalidateStats();
  ctx.emit({ type: 'cargoChanged', shipId: ctx.id, time: st.time, itemId, delta: -accepted, quantity: item.quantity, usedVolume: usedCargoVolume(st.cargo) });
  return accepted < quantity ? { ok: true, accepted, reason: 'insufficient' } : { ok: true, accepted };
}
