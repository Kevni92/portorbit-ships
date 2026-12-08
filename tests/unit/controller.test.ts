import { describe, expect, it } from 'vitest';
import {
  createDefaultModuleRegistry,
  EventBus,
  FixedStepClock,
  generateShip,
  moduleDemand,
  ShipController,
  type ModulePowerEvent,
  type ShipEvent,
  type ShipEventMap,
} from '../../src/core';

const registry = createDefaultModuleRegistry();
const corvette = generateShip({ seed: 'test-korvette', role: 'corvette', size: 'M' });
const freighter = generateShip({ seed: 'test-frachter', role: 'freighter', size: 'L' });

function ship(template = corvette): ShipController {
  return ShipController.fromTemplate(template, { registry });
}

function record(s: ShipController): ShipEvent[] {
  const list: ShipEvent[] = [];
  s.events.onAny((e) => list.push(e));
  return list;
}

const ofType = <K extends ShipEvent['type']>(list: ShipEvent[], type: K): ShipEventMap[K][] =>
  list.filter((e): e is ShipEventMap[K] => e.type === type);

describe('equipment', () => {
  it('explains why a module does not fit', () => {
    const s = ship();
    const weapon = s.definition.slots.find((x) => x.kind === 'weapon')!;
    const internal = s.definition.slots.find((x) => x.kind === 'internal' && s.getModule(x.id)?.def.type !== 'hyperdrive')!;
    expect(s.canInstall('gibt-es-nicht', 'laser-pulse-S').code).toBe('unknown-slot');
    expect(s.canInstall(weapon.id, 'gibt-es-nicht').code).toBe('unknown-module');
    expect(s.canInstall(weapon.id, 'cargo-hold-S').code).toBe('slot-kind');
    expect(s.canInstall(internal.id, 'hyperdrive-S').code).toBe('max-per-ship');
    if (weapon.size !== 'H') expect(s.canInstall(weapon.id, 'laser-pulse-H').code).toBe('too-large');
    const ok = s.canInstall(weapon.id, 'railgun-S');
    expect(ok).toEqual({ ok: true, code: 'ok', reason: '' });
  });

  it('installs, replaces and removes modules with events and updated stats', () => {
    const s = ship();
    const events = record(s);
    const weapon = s.definition.slots.find((x) => x.kind === 'weapon')!;
    const before = s.getModule(weapon.id)!.def.id;
    const r = s.install(weapon.id, 'railgun-S');
    expect(r.ok).toBe(true);
    expect(r.replaced?.definitionId).toBe(before);
    expect(s.loadout()[weapon.id]).toBe('railgun-S');
    expect(ofType(events, 'moduleRemoved')[0]?.definitionId).toBe(before);
    expect(ofType(events, 'moduleInstalled')[0]?.definitionId).toBe('railgun-S');

    const mass = s.stats.mass;
    expect(s.uninstall(weapon.id).ok).toBe(true);
    expect(s.stats.mass).toBeLessThan(mass);
    expect(s.uninstall(weapon.id).code).toBe('empty-slot');
    expect(s.install('gibt-es-nicht', 'railgun-S').ok).toBe(false);
  });

  it('refuses to remove a cargo hold that is in use', () => {
    const s = ship(freighter);
    const hold = s.modulesOfType('cargoHold')[0]!;
    expect(s.loadCargo('erz', Math.floor(s.stats.cargoCapacity)).ok).toBe(true);
    expect(s.uninstall(hold.slot.id).code).toBe('cargo-in-use');
  });
});

describe('energy', () => {
  it('reports the first activation as online, not as restored', () => {
    const s = ship();
    const events = record(s);
    s.update(1 / 60);
    const power = ofType(events, 'modulePowerChanged');
    expect(power.length).toBeGreaterThan(0);
    expect(power.every((e) => e.powered && e.reason === 'online')).toBe(true);
  });

  it('sheds consumers by priority during a shortage and restores them afterwards', () => {
    const s = ship();
    s.update(1 / 60);
    const consumers = [...s.modules.values()].filter((m) => m.def.type !== 'reactor' && m.def.powerDraw > 0);
    const demand = consumers.reduce((a, m) => a + moduleDemand(s, m), 0);
    const reactors = s.modulesOfType('reactor');
    const output = reactors.reduce((a, m) => a + (m.def.stats.powerOutput ?? 0), 0);
    for (const r of reactors) s.setModuleCondition(r.slot.id, (demand * 0.5) / output);
    s.state.energy = 0;

    const events = record(s);
    s.update(1 / 60);
    const shed = new Set(s.energyFlow.shed);
    expect(shed.size).toBeGreaterThan(0);
    expect(ofType(events, 'energyShortage')).toHaveLength(1);
    const byPriority = [...consumers].sort((a, b) => a.data.priority - b.data.priority);
    expect(shed.has(byPriority[0]!.slot.id)).toBe(false);
    const lost = ofType(events, 'modulePowerChanged').filter((e) => !e.powered);
    expect(lost.every((e: ModulePowerEvent) => e.reason === 'shortage' && shed.has(e.slotId))).toBe(true);

    events.length = 0;
    s.repairModules();
    s.update(1 / 60);
    expect(s.energyFlow.shed).toHaveLength(0);
    const restored = ofType(events, 'modulePowerChanged').filter((e) => e.powered);
    expect(new Set(restored.map((e) => e.slotId))).toEqual(shed);
    expect(restored.every((e) => e.reason === 'restored')).toBe(true);
  });

  it('cuts all consumers when every reactor is disabled and the storage is empty', () => {
    const s = ship();
    s.update(1 / 60);
    for (const r of s.modulesOfType('reactor')) s.setModuleEnabled(r.slot.id, false);
    s.state.energy = 0;
    const events = record(s);
    s.update(1 / 60);
    expect(s.stats.energyProduction).toBe(0);
    expect(ofType(events, 'modulePowerChanged').some((e) => e.reason === 'disabled')).toBe(true);
    expect(s.energyFlow.consumption).toBe(0);
  });
});

describe('combat and resources', () => {
  it('drains the shield before the hull and destroys the ship at zero hull', () => {
    const s = ship();
    const events = record(s);
    expect(s.state.shield).toBe(s.stats.maxShield);
    const first = s.applyDamage(1, 'energy');
    expect(first.shieldDamage).toBeGreaterThan(0);
    expect(first.hullDamage).toBe(0);
    expect(s.state.hull).toBe(s.stats.maxHull);

    while (s.state.shield > 0) s.applyDamage(5, 'energy');
    expect(ofType(events, 'shieldCollapsed')).toHaveLength(1);
    const hit = s.applyDamage(10, 'kinetic', { worldPoint: { x: 10, y: 0 } });
    expect(hit.hullDamage).toBeGreaterThan(0);
    expect(s.state.hull).toBeLessThan(s.stats.maxHull);

    const kill = s.applyDamage(1e9, 'explosive');
    expect(kill.destroyed).toBe(true);
    expect(ofType(events, 'shipDestroyed')).toHaveLength(1);
    const count = events.length;
    expect(s.applyDamage(50).hullDamage).toBe(0);
    expect(events).toHaveLength(count);

    s.resetResources();
    expect(s.state.destroyed).toBe(false);
    expect(s.state.hull).toBe(s.stats.maxHull);
  });

  it('regenerates the shield after the regeneration delay', () => {
    const s = ship();
    const events = record(s);
    while (s.state.shield > 0) s.applyDamage(5, 'energy');
    s.update(s.stats.shieldDelay * 0.5);
    expect(s.state.shield).toBe(0);
    for (let t = 0; t < s.stats.shieldDelay + 2; t += 0.1) s.update(0.1);
    expect(s.state.shield).toBeGreaterThan(0);
    expect(ofType(events, 'shieldRestored').length).toBeGreaterThan(0);
  });

  it('loads cargo up to the capacity and reports the rest', () => {
    const s = ship(freighter);
    const events = record(s);
    const cap = Math.floor(s.stats.cargoCapacity);
    const mass = s.stats.mass;
    const r = s.loadCargo('erz', cap + 5, 1, 2);
    expect(r).toEqual({ ok: true, accepted: cap, reason: 'capacity' });
    expect(s.cargoVolume).toBe(cap);
    expect(s.stats.mass).toBeCloseTo(mass + cap * 2, 5);
    expect(ofType(events, 'cargoRejected')[0]).toMatchObject({ requested: cap + 5, accepted: cap, reason: 'capacity' });
    expect(s.loadCargo('erz', 1).ok).toBe(false);

    const u = s.unloadCargo('erz', cap + 1);
    expect(u).toEqual({ ok: true, accepted: cap, reason: 'insufficient' });
    expect(s.state.cargo).toEqual([]);
    expect(s.loadCargo('', 1).reason).toBe('invalid');
  });
});

describe('hyperjump', () => {
  it('charges, becomes ready and consumes fuel on execution', () => {
    const s = ship();
    const events = record(s);
    const range = s.stats.hyperRange;
    expect(range).toBeGreaterThan(1);
    expect(s.prepareHyperjump(range + 1).code).toBe('out-of-range');
    expect(s.prepareHyperjump(0).code).toBe('invalid');
    expect(s.executeJump().code).toBe('not-ready');
    expect(s.prepareHyperjump(1).ok).toBe(true);
    expect(s.prepareHyperjump(1).code).toBe('busy');
    for (let t = 0; t < s.stats.hyperChargeTime + 0.5; t += 0.1) s.update(0.1);
    expect(s.state.hyperjump.phase).toBe('ready');
    const fuel = s.state.fuel;
    expect(s.executeJump().ok).toBe(true);
    expect(s.state.fuel).toBeCloseTo(fuel - s.stats.hyperFuelPerLy, 6);
    expect(ofType(events, 'hyperjump').map((e) => e.phase)).toEqual(['charging', 'ready', 'executed']);
    expect(s.state.hyperjump.phase).toBe('idle');
  });

  it('rejects jumps without fuel, without drive and allows cancelling', () => {
    const s = ship();
    s.state.fuel = 0;
    expect(s.prepareHyperjump(1).code).toBe('fuel');
    s.refuel();
    expect(s.prepareHyperjump(1).ok).toBe(true);
    expect(s.cancelHyperjump()).toBe(true);
    expect(s.cancelHyperjump()).toBe(false);
    s.uninstall(s.modulesOfType('hyperdrive')[0]!.slot.id);
    expect(s.prepareHyperjump(1).code).toBe('no-drive');
  });
});

describe('simulation', () => {
  it('runs fixed steps independent of the frame length', () => {
    const clock = new FixedStepClock(1 / 60, 8);
    expect(clock.advance(0.05, () => {})).toBe(3);
    expect(clock.advance(1 / 120, () => {})).toBe(0);
    expect(clock.alpha).toBeCloseTo(0.5, 5);
    expect(clock.advance(10, () => {})).toBe(8);
    expect(clock.advance(-1, () => {})).toBe(0);
  });

  it('produces the same flight path for different frame rates', () => {
    const a = ship();
    const b = ship();
    for (const s of [a, b]) {
      s.setThrottle(1);
      s.setTurn(0.4);
    }
    for (let i = 0; i < 120; i++) a.update(1 / 60);
    for (let i = 0; i < 40; i++) b.update(0.05);
    expect(a.state.time).toBeCloseTo(b.state.time, 6);
    expect(a.state.position.x).toBeCloseTo(b.state.position.x, 4);
    expect(a.state.position.y).toBeCloseTo(b.state.position.y, 4);
    expect(a.state.angle).toBeCloseTo(b.state.angle, 6);
    expect(Math.hypot(a.state.velocity.x, a.state.velocity.y)).toBeGreaterThan(10);
  });

  it('fires weapons of a group and reports cooldowns', () => {
    const s = ship();
    s.update(1 / 60);
    const shots = s.fireGroup(1, { x: 1000, y: 0 });
    expect(shots.length).toBeGreaterThan(0);
    expect(shots.some((r) => r.ok)).toBe(true);
    expect(s.fireGroup(1).every((r) => !r.ok)).toBe(true);
  });

  it('shares one event bus between several ships', () => {
    const bus = new EventBus<ShipEventMap>();
    const a = ShipController.fromTemplate(corvette, { registry, events: bus, id: 'a' });
    const b = ShipController.fromTemplate(corvette, { registry, events: bus, id: 'b' });
    const ids = new Set<string>();
    const off = bus.on('shieldHit', (e) => ids.add(e.shipId));
    a.applyDamage(1);
    b.applyDamage(1);
    off();
    a.applyDamage(1);
    expect([...ids]).toEqual(['a', 'b']);
    a.dispose();
    let seen = 0;
    bus.on('shieldHit', () => seen++);
    b.applyDamage(1);
    expect(seen).toBe(1);
  });
});
