import type { DamageType } from '../events/events';
import { modulePlacement } from '../generator/compose';
import { clamp, localToWorld, rotate, type Vec2, worldToLocal, wrapAngle } from '../math/vec2';
import { WEAPON_TYPES } from '../model/module';
import { sizeIndex } from '../model/size';
import type { InstalledModule } from './EquipmentSystem';
import { isOperational, runtimeOf, type ShipContext } from './context';

export interface FireResult {
  slotId: string;
  ok: boolean;
  reason?: 'cooldown' | 'energy' | 'disabled' | 'arc' | 'destroyed';
  shotId?: string;
}

export interface DamageOptions {
  /** World space impact point; defaults to the ship center. */
  worldPoint?: Vec2;
  shotId?: string;
  sourceId?: string;
}

export interface DamageResult {
  shieldDamage: number;
  hullDamage: number;
  destroyed: boolean;
}

const SHIELD_MULT: Record<DamageType, number> = { energy: 1.2, kinetic: 0.8, explosive: 1, collision: 1 };
const HULL_MULT: Record<DamageType, number> = { energy: 0.85, kinetic: 1.15, explosive: 1.3, collision: 1 };
/** Maximum aim error at which a turret may fire (rad). */
const TURRET_TOLERANCE = 0.25;

/**
 * Weapons, turret tracking, mining lasers, shields, damage and repairs. The system only
 * emits events; projectiles and hit detection belong to the game, which reports hits
 * back through `applyDamage`.
 */
export class CombatSystem {
  /** World space aim point used by turrets, sensors and mining lasers. */
  aimPoint: Vec2 | null = null;
  private shotCounter = 0;
  private barrel = new Map<string, number>();
  private beams = new Map<string, boolean>();
  private miningAcc = new Map<string, number>();
  private miningTime = 0;
  private repairAcc = 0;
  private repairTime = 0;
  private shieldDown = false;

  update(ctx: ShipContext, dt: number): void {
    const st = ctx.state;
    for (const m of ctx.modules.values()) {
      const rt = runtimeOf(ctx, m.slot.id);
      if (rt.cooldown > 0) rt.cooldown = Math.max(0, rt.cooldown - dt);
      if (m.slot.kind === 'turret') this.trackTurret(ctx, m, dt);
      else if (m.def.type === 'sensor' && m.def.visual?.component === 'sensor' && isOperational(ctx, m)) {
        rt.aim = wrapAngle((rt.aim ?? 0) + dt * (0.9 - sizeIndex(m.def.size) * 0.15));
      }
    }
    if (st.destroyed) return;
    this.updateMining(ctx, dt);
    this.updateShield(ctx, dt);
    this.updateRepair(ctx, dt);
  }

  fireGroup(ctx: ShipContext, group: number): FireResult[] {
    const results: FireResult[] = [];
    for (const m of ctx.modules.values()) {
      if ((m.data.weaponGroup ?? 0) !== group || m.def.type === 'miningLaser' || !WEAPON_TYPES.includes(m.def.type)) continue;
      results.push(this.fire(ctx, m, group));
    }
    return results;
  }

  fire(ctx: ShipContext, m: InstalledModule, group = m.data.weaponGroup ?? 0): FireResult {
    const st = ctx.state;
    const rt = runtimeOf(ctx, m.slot.id);
    const slotId = m.slot.id;
    const failed = (reason: NonNullable<FireResult['reason']>): FireResult => {
      if (reason !== 'cooldown') ctx.emit({ type: 'weaponFireFailed', shipId: ctx.id, time: st.time, slotId, reason });
      return { slotId, ok: false, reason };
    };
    if (st.destroyed) return failed('destroyed');
    if (!isOperational(ctx, m)) return failed('disabled');
    if (rt.cooldown > 0) return failed('cooldown');
    const s = m.def.stats;
    const cost = s.energyPerShot ?? 0;
    if (st.energy < cost) return failed('energy');
    if (m.slot.kind === 'turret' && this.aimPoint) {
      const err = Math.abs(wrapAngle(this.desiredAim(ctx, m, this.aimPoint) - (rt.aim ?? 0)));
      if (err > TURRET_TOLERANCE) return failed('arc');
    }
    st.energy -= cost;
    rt.cooldown = s.cooldown ?? 1;
    const muzzle = this.muzzle(ctx, m, true);
    const shotId = `${ctx.id}#${++this.shotCounter}`;
    const range = s.range ?? 1000;
    const aim = this.aimPoint ?? { x: muzzle.origin.x + muzzle.direction.x * range, y: muzzle.origin.y + muzzle.direction.y * range };
    ctx.emit({
      type: 'weaponFired',
      shipId: ctx.id,
      time: st.time,
      shotId,
      slotId,
      weaponType: m.def.type,
      group,
      origin: muzzle.origin,
      direction: muzzle.direction,
      aim,
      damage: (s.damage ?? 0) * m.data.condition,
      damageType: m.def.type === 'railgun' ? 'kinetic' : 'energy',
      range,
      projectileSpeed: s.projectileSpeed ?? 0,
      inheritVelocity: { ...st.velocity },
      size: m.def.size,
    });
    return { slotId, ok: true, shotId };
  }

  setMiningLaser(ctx: ShipContext, active: boolean, slotId?: string): number {
    let n = 0;
    for (const m of ctx.modules.values()) {
      if (m.def.type !== 'miningLaser' || (slotId && m.slot.id !== slotId)) continue;
      runtimeOf(ctx, m.slot.id).active = active;
      n++;
    }
    return n;
  }

  applyDamage(ctx: ShipContext, amount: number, type: DamageType, opts: DamageOptions = {}): DamageResult {
    const st = ctx.state;
    const stats = ctx.stats;
    const result: DamageResult = { shieldDamage: 0, hullDamage: 0, destroyed: st.destroyed };
    if (st.destroyed || !(amount > 0)) return result;
    const world = opts.worldPoint ?? { ...st.position };
    const local = worldToLocal(world, st.position, st.angle);
    const base = { shipId: ctx.id, time: st.time, ...(opts.shotId ? { shotId: opts.shotId } : {}) };

    let remaining = amount;
    if (st.shield > 0) {
      const effective = amount * SHIELD_MULT[type];
      const absorbed = Math.min(st.shield, effective);
      st.shield -= absorbed;
      remaining = (effective - absorbed) / SHIELD_MULT[type];
      result.shieldDamage = absorbed;
      const e = ctx.definition.visual.shield;
      const t = Math.atan2((local.y - e.cy) / e.ry, (local.x - e.cx) / e.rx);
      const onShield = { x: e.cx + Math.cos(t) * e.rx, y: e.cy + Math.sin(t) * e.ry };
      ctx.emit({
        type: 'shieldHit',
        ...base,
        localPoint: onShield,
        worldPoint: localToWorld(onShield, st.position, st.angle),
        absorbed,
        shieldFraction: stats.maxShield > 0 ? st.shield / stats.maxShield : 0,
      });
      if (st.shield <= 1e-6) {
        st.shield = 0;
        this.shieldDown = true;
        ctx.emit({ type: 'shieldCollapsed', shipId: ctx.id, time: st.time });
      }
    }
    st.shieldRegenDelay = stats.shieldDelay;
    if (remaining <= 1e-6) return result;

    const dmg = remaining * HULL_MULT[type] * (1 - stats.armorRating);
    st.hull = Math.max(0, st.hull - dmg);
    result.hullDamage = dmg;
    const b = ctx.definition.visual.bounds;
    const hitLocal = { x: clamp(local.x, b.minX, b.maxX), y: clamp(local.y, b.minY, b.maxY) };
    ctx.emit({
      type: 'hullHit',
      ...base,
      localPoint: hitLocal,
      worldPoint: localToWorld(hitLocal, st.position, st.angle),
      damage: dmg,
      hullFraction: stats.maxHull > 0 ? st.hull / stats.maxHull : 0,
      damageType: type,
    });
    this.damageNearestModule(ctx, hitLocal, dmg);

    if (st.hull <= 0) {
      st.destroyed = true;
      result.destroyed = true;
      st.controls.throttle = 0;
      for (const m of ctx.modules.values()) runtimeOf(ctx, m.slot.id).active = false;
      ctx.emit({
        type: 'shipDestroyed',
        shipId: ctx.id,
        time: st.time,
        worldPoint: { ...st.position },
        radius: Math.max(ctx.definition.dimensions.length, ctx.definition.dimensions.width) / 2,
        ...(opts.sourceId ? { sourceId: opts.sourceId } : {}),
      });
    }
    return result;
  }

  /** Clears volatile bookkeeping, e.g. after loading a saved state. */
  reset(ctx: ShipContext): void {
    this.barrel.clear();
    this.beams.clear();
    this.miningAcc.clear();
    this.shieldDown = ctx.state.shield <= 0 && ctx.stats.maxShield > 0;
  }

  /** World muzzle position and direction of a weapon (or any external module). */
  muzzle(ctx: ShipContext, m: InstalledModule, advanceBarrel = false): { origin: Vec2; direction: Vec2 } {
    const st = ctx.state;
    const slot = m.slot;
    const aim = slot.kind === 'turret' ? ctx.state.modules[slot.id]?.aim ?? 0 : 0;
    const angle = st.angle + slot.angle + aim;
    const placement = modulePlacement(ctx.definition, slot, m.def);
    let local = { x: slot.x, y: slot.y };
    if (placement) {
      const geo = ctx.library.get(placement.family, placement.size, placement.params);
      const muzzles = geo.anchors.filter((a) => a.kind === 'muzzle');
      if (muzzles.length) {
        const i = this.barrel.get(slot.id) ?? 0;
        if (advanceBarrel) this.barrel.set(slot.id, (i + 1) % muzzles.length);
        const a = muzzles[i % muzzles.length]!;
        const pivot = geo.head?.pivot ?? { x: 0, y: 0 };
        const inComponent = slot.kind === 'turret' ? { x: pivot.x + rotate(a, aim).x, y: pivot.y + rotate(a, aim).y } : a;
        const r = rotate(inComponent, placement.rotation);
        local = { x: slot.x + r.x, y: slot.y + r.y };
      }
    }
    return { origin: localToWorld(local, st.position, st.angle), direction: { x: Math.cos(angle), y: Math.sin(angle) } };
  }

  /** Desired local head angle of a turret to face a world point, limited by its arc. */
  desiredAim(ctx: ShipContext, m: InstalledModule, target: Vec2): number {
    const st = ctx.state;
    const pos = localToWorld({ x: m.slot.x, y: m.slot.y }, st.position, st.angle);
    const want = wrapAngle(Math.atan2(target.y - pos.y, target.x - pos.x) - st.angle - m.slot.angle);
    const arc = m.slot.arc ?? Math.PI;
    return clamp(want, -arc, arc);
  }

  private trackTurret(ctx: ShipContext, m: InstalledModule, dt: number): void {
    const rt = runtimeOf(ctx, m.slot.id);
    if (!isOperational(ctx, m) || ctx.state.destroyed) return;
    const target = this.aimPoint ? this.desiredAim(ctx, m, this.aimPoint) : 0;
    const current = rt.aim ?? 0;
    const speed = (3.2 / (1 + sizeIndex(m.def.size) * 0.45)) * m.data.condition;
    const diff = wrapAngle(target - current);
    const next = current + clamp(diff, -speed * dt, speed * dt);
    const arc = m.slot.arc ?? Math.PI;
    rt.aim = arc >= Math.PI ? wrapAngle(next) : clamp(next, -arc, arc);
  }

  private updateMining(ctx: ShipContext, dt: number): void {
    const st = ctx.state;
    this.miningTime += dt;
    const flush = this.miningTime >= 0.25;
    for (const m of ctx.modules.values()) {
      if (m.def.type !== 'miningLaser') continue;
      const rt = runtimeOf(ctx, m.slot.id);
      const firing = rt.active && isOperational(ctx, m);
      const { origin, direction } = this.muzzle(ctx, m);
      const range = m.def.stats.range ?? 300;
      let target = { x: origin.x + direction.x * range, y: origin.y + direction.y * range };
      if (this.aimPoint) {
        const d = Math.hypot(this.aimPoint.x - origin.x, this.aimPoint.y - origin.y);
        const along = (this.aimPoint.x - origin.x) * direction.x + (this.aimPoint.y - origin.y) * direction.y;
        if (d <= range && along > d * 0.95) target = { ...this.aimPoint };
      }
      if ((this.beams.get(m.slot.id) ?? false) !== firing) {
        this.beams.set(m.slot.id, firing);
        ctx.emit({ type: 'miningLaser', shipId: ctx.id, time: st.time, slotId: m.slot.id, active: firing, origin, target });
      }
      if (!firing) continue;
      const acc = (this.miningAcc.get(m.slot.id) ?? 0) + (m.def.stats.miningRate ?? 1) * dt * m.data.condition;
      if (flush) {
        ctx.emit({ type: 'miningTick', shipId: ctx.id, time: st.time, slotId: m.slot.id, origin, target, amount: acc, range });
        this.miningAcc.set(m.slot.id, 0);
      } else this.miningAcc.set(m.slot.id, acc);
    }
    if (flush) this.miningTime = 0;
  }

  private updateShield(ctx: ShipContext, dt: number): void {
    const st = ctx.state;
    const max = ctx.stats.maxShield;
    if (st.shield > max) st.shield = max;
    if (st.shieldRegenDelay > 0) {
      st.shieldRegenDelay = Math.max(0, st.shieldRegenDelay - dt);
      return;
    }
    if (st.shield >= max) return;
    let regen = 0;
    for (const m of ctx.modules.values()) {
      if (m.def.type === 'shieldGenerator' && isOperational(ctx, m)) regen += (m.def.stats.shieldRegen ?? 0) * m.data.condition;
    }
    if (regen <= 0) return;
    st.shield = Math.min(max, st.shield + regen * dt);
    if (this.shieldDown && st.shield > 0) {
      this.shieldDown = false;
      ctx.emit({ type: 'shieldRestored', shipId: ctx.id, time: st.time });
    }
  }

  private updateRepair(ctx: ShipContext, dt: number): void {
    const st = ctx.state;
    const max = ctx.stats.maxHull;
    this.repairTime += dt;
    if (st.hull < max) {
      let rate = 0;
      for (const m of ctx.modules.values()) {
        if (m.def.type === 'repairSystem' && isOperational(ctx, m)) rate += (m.def.stats.repairRate ?? 0) * m.data.condition;
      }
      const amount = Math.min(max - st.hull, rate * dt);
      st.hull += amount;
      this.repairAcc += amount;
    }
    if (this.repairTime >= 1) {
      if (this.repairAcc > 0) {
        ctx.emit({ type: 'hullRepaired', shipId: ctx.id, time: st.time, amount: this.repairAcc, hullFraction: max > 0 ? st.hull / max : 0 });
      }
      this.repairAcc = 0;
      this.repairTime = 0;
    }
  }

  private damageNearestModule(ctx: ShipContext, local: Vec2, damage: number): void {
    let best: InstalledModule | undefined;
    let bestD = Infinity;
    for (const m of ctx.modules.values()) {
      if (!m.slot.external || m.data.condition <= 0) continue;
      const d = Math.hypot(m.slot.x - local.x, m.slot.y - local.y);
      if (d < bestD) {
        bestD = d;
        best = m;
      }
    }
    if (!best) return;
    const reach = Math.max(4, ctx.definition.dimensions.width * 0.35);
    if (bestD > reach) return;
    const loss = Math.min(best.data.condition, (damage / Math.max(1, ctx.stats.maxHull)) * 2.5 * (1 - bestD / reach / 2));
    if (loss < 0.002) return;
    best.data.condition = Math.max(0, Math.round((best.data.condition - loss) * 1000) / 1000);
    ctx.invalidateStats();
    ctx.emit({ type: 'moduleDamaged', shipId: ctx.id, time: ctx.state.time, slotId: best.slot.id, condition: best.data.condition });
  }
}
