import { ComponentLibrary } from '../components/ComponentLibrary';
import { EventBus } from '../events/EventBus';
import type { DamageType, ShipEventMap } from '../events/events';
import { composeShipVisual, type ComposeOptions } from '../generator/compose';
import type { Vec2 } from '../math/vec2';
import type { ComponentPlacement } from '../model/component';
import type { ModuleDefinition, ModuleInstanceData, ModuleType } from '../model/module';
import { PALETTES, type Palette } from '../model/palette';
import type { ShipDefinition, ShipInstanceData, ShipRuntimeState, ShipStats, ShipTemplate } from '../model/ship';
import { createDefaultModuleRegistry } from '../registry/defaultModules';
import type { ModuleRegistry } from '../registry/ModuleRegistry';
import { cargoMass, type CargoResult, loadCargo, unloadCargo, usedCargoVolume } from '../systems/CargoSystem';
import { CombatSystem, type DamageOptions, type DamageResult, type FireResult } from '../systems/CombatSystem';
import { checkCompatibility, type CompatibilityResult, computeStats, type InstalledModule } from '../systems/EquipmentSystem';
import { EnergySystem } from '../systems/EnergySystem';
import { FixedStepClock } from '../systems/FixedStepClock';
import { MovementSystem } from '../systems/MovementSystem';
import { isOperational, type ShipContext } from '../systems/context';

export type ShipEventBus = EventBus<ShipEventMap>;

export interface ShipControllerOptions {
  id?: string;
  name?: string;
  registry?: ModuleRegistry;
  library?: ComponentLibrary;
  palette?: Palette;
  /** Shared bus for several ships; every controller creates its own otherwise. */
  events?: ShipEventBus;
  /** Fixed simulation step in seconds (default 1/60). */
  step?: number;
  position?: Vec2;
  angle?: number;
  faction?: string;
  templateId?: string;
}

export interface InstallOptions {
  /** Condition of the new module (0..1). */
  condition?: number;
  weaponGroup?: number;
  priority?: number;
}

export interface InstallResult extends CompatibilityResult {
  instanceId?: string;
  /** Module that was replaced by this installation. */
  replaced?: ModuleInstanceData;
}

export interface UninstallResult {
  ok: boolean;
  code: 'ok' | 'empty-slot' | 'cargo-in-use';
  reason: string;
  module?: ModuleInstanceData;
}

export type HyperjumpCode = 'ok' | 'no-drive' | 'drive-offline' | 'out-of-range' | 'fuel' | 'busy' | 'not-ready' | 'destroyed' | 'invalid';

export interface HyperjumpResult {
  ok: boolean;
  code: HyperjumpCode;
  reason: string;
}

const DEFAULT_GROUP: Partial<Record<ModuleType, number>> = { laser: 1, railgun: 1, miningLaser: 3 };

let controllerCounter = 0;

/**
 * Central runtime object for one ship ("Schiffscontroller"). It owns the installed
 * modules and the runtime state, advances all systems with a fixed time step and
 * reports every change through typed events. It is completely renderer independent.
 */
export class ShipController implements ShipContext {
  readonly id: string;
  name: string;
  readonly definition: ShipDefinition;
  readonly registry: ModuleRegistry;
  readonly library: ComponentLibrary;
  readonly events: ShipEventBus;
  palette: Palette;
  faction?: string;
  templateId?: string;
  readonly state: ShipRuntimeState;
  /** Problems found while applying a template loadout (invalid modules are skipped). */
  readonly warnings: string[] = [];

  private readonly ownsEvents: boolean;
  private readonly installed = new Map<string, InstalledModule>();
  private cachedStats: ShipStats;
  private statsDirty = false;
  private instanceCounter = 0;
  private readonly clock: FixedStepClock;
  private readonly energy = new EnergySystem();
  private readonly movement = new MovementSystem();
  private readonly combat = new CombatSystem();

  constructor(definition: ShipDefinition, opts: ShipControllerOptions = {}) {
    this.id = opts.id ?? `ship-${++controllerCounter}`;
    this.name = opts.name ?? definition.name;
    this.definition = definition;
    this.registry = opts.registry ?? createDefaultModuleRegistry();
    this.library = opts.library ?? new ComponentLibrary();
    this.ownsEvents = !opts.events;
    this.events = opts.events ?? new EventBus<ShipEventMap>();
    this.palette = opts.palette ?? (PALETTES[0] as Palette);
    if (opts.faction) this.faction = opts.faction;
    if (opts.templateId) this.templateId = opts.templateId;
    this.clock = new FixedStepClock(opts.step ?? 1 / 60);
    this.cachedStats = computeStats(definition, []);
    this.state = {
      time: 0,
      position: { ...(opts.position ?? { x: 0, y: 0 }) },
      velocity: { x: 0, y: 0 },
      angle: opts.angle ?? 0,
      angularVelocity: 0,
      hull: this.cachedStats.maxHull,
      shield: 0,
      energy: this.cachedStats.energyCapacity,
      fuel: this.cachedStats.fuelCapacity,
      cargo: [],
      modules: {},
      shieldRegenDelay: 0,
      hyperjump: { phase: 'idle', progress: 0, distance: 0 },
      controls: { throttle: 0, strafe: 0, turn: 0, targetHeading: null, flightAssist: true, brake: false },
      propulsion: { main: 0, thrusters: {} },
      destroyed: false,
    };
  }

  /** Creates a ship from a template, installs the default loadout and fills all resources. */
  static fromTemplate(template: ShipTemplate, opts: ShipControllerOptions = {}): ShipController {
    const ship = new ShipController(template.definition, { name: template.name, palette: template.palette, templateId: template.id, ...opts });
    for (const [slotId, defId] of Object.entries(template.loadout)) {
      const r = ship.install(slotId, defId, template.weaponGroups?.[slotId] !== undefined ? { weaponGroup: template.weaponGroups[slotId] as number } : {});
      if (!r.ok) ship.warnings.push(`${slotId}: ${defId} – ${r.reason}`);
    }
    ship.resetResources();
    return ship;
  }

  /** Restores a ship from serialized instance data (see `toData`). */
  static fromData(data: ShipInstanceData, opts: Omit<ShipControllerOptions, 'id' | 'name' | 'palette'> = {}): ShipController {
    const ship = new ShipController(data.definition, {
      ...opts,
      id: data.id,
      name: data.name,
      palette: data.palette,
      ...(data.faction ? { faction: data.faction } : {}),
      ...(data.templateId ? { templateId: data.templateId } : {}),
    });
    for (const m of data.modules) {
      const slot = data.definition.slots.find((s) => s.id === m.slotId);
      const def = ship.registry.get(m.definitionId);
      if (!slot || !def) {
        ship.warnings.push(`${m.slotId}: ${m.definitionId} – unbekannt`);
        continue;
      }
      ship.installed.set(slot.id, { slot, def, data: { ...m } });
      const n = Number(m.instanceId.split(':').pop());
      if (Number.isFinite(n)) ship.instanceCounter = Math.max(ship.instanceCounter, n);
    }
    Object.assign(ship.state, structuredClone(data.state));
    ship.statsDirty = true;
    ship.combat.reset(ship);
    return ship;
  }

  // -------------------------------------------------------------------------
  // ShipContext
  // -------------------------------------------------------------------------

  get stats(): ShipStats {
    if (this.statsDirty) this.refreshStats(false);
    return this.cachedStats;
  }

  get modules(): ReadonlyMap<string, InstalledModule> {
    return this.installed;
  }

  emit<K extends keyof ShipEventMap>(event: ShipEventMap[K]): void {
    this.events.emit(event);
  }

  invalidateStats(): void {
    this.statsDirty = true;
  }

  // -------------------------------------------------------------------------
  // Equipment
  // -------------------------------------------------------------------------

  /** Checks whether a module definition fits into a slot (including replacement of the current content). */
  canInstall(slotId: string, definitionId: string): CompatibilityResult {
    const slot = this.definition.slots.find((s) => s.id === slotId);
    return checkCompatibility(this.definition, slot, this.registry.get(definitionId), this.registry, this.loadoutMap());
  }

  install(slotId: string, definitionId: string, opts: InstallOptions = {}): InstallResult {
    const check = this.canInstall(slotId, definitionId);
    if (!check.ok) return check;
    const slot = this.definition.slots.find((s) => s.id === slotId)!;
    const def = this.registry.require(definitionId);
    let replaced: ModuleInstanceData | undefined;
    if (this.installed.has(slotId)) {
      const r = this.removeModule(slotId);
      replaced = r;
    }
    const data: ModuleInstanceData = {
      instanceId: `${this.id}:${slotId}:${++this.instanceCounter}`,
      definitionId,
      slotId,
      condition: Math.min(1, Math.max(0, opts.condition ?? 1)),
      enabled: true,
      priority: opts.priority ?? def.priority,
    };
    const group = opts.weaponGroup ?? DEFAULT_GROUP[def.type];
    if (group !== undefined) data.weaponGroup = slot.kind === 'turret' && opts.weaponGroup === undefined && def.type !== 'miningLaser' ? 2 : group;
    this.installed.set(slotId, { slot, def, data });
    delete this.state.modules[slotId];
    this.emit({ type: 'moduleInstalled', shipId: this.id, time: this.state.time, slotId, instanceId: data.instanceId, definitionId });
    this.equipmentChanged();
    return replaced ? { ...check, instanceId: data.instanceId, replaced } : { ...check, instanceId: data.instanceId };
  }

  uninstall(slotId: string): UninstallResult {
    const m = this.installed.get(slotId);
    if (!m) return { ok: false, code: 'empty-slot', reason: 'Der Slot ist leer.' };
    if (m.def.type === 'cargoHold') {
      const remaining = this.stats.cargoCapacity - (m.def.stats.cargoCapacity ?? 0) * m.data.condition;
      if (usedCargoVolume(this.state.cargo) > remaining + 1e-6) {
        return { ok: false, code: 'cargo-in-use', reason: 'Der Frachtraum ist belegt – zuerst Fracht entladen.' };
      }
    }
    const data = this.removeModule(slotId);
    this.equipmentChanged();
    return { ok: true, code: 'ok', reason: '', module: data };
  }

  /** Replaces the module in a slot; equivalent to `install` on an occupied slot. */
  replace(slotId: string, definitionId: string, opts: InstallOptions = {}): InstallResult {
    return this.install(slotId, definitionId, opts);
  }

  setModuleEnabled(slotId: string, enabled: boolean): boolean {
    const m = this.installed.get(slotId);
    if (!m || m.data.enabled === enabled) return false;
    m.data.enabled = enabled;
    this.emit({ type: 'moduleToggled', shipId: this.id, time: this.state.time, slotId, enabled });
    this.equipmentChanged(false);
    return true;
  }

  /** Lower numbers are supplied first during energy shortages. */
  setModulePriority(slotId: string, priority: number): boolean {
    const m = this.installed.get(slotId);
    if (!m) return false;
    m.data.priority = priority;
    return true;
  }

  assignWeaponGroup(slotId: string, group: number): boolean {
    const m = this.installed.get(slotId);
    if (!m || !['laser', 'railgun', 'miningLaser'].includes(m.def.type)) return false;
    m.data.weaponGroup = group;
    return true;
  }

  /** Sets the condition of a module (0..1), e.g. after external damage or repairs. */
  setModuleCondition(slotId: string, condition: number): boolean {
    const m = this.installed.get(slotId);
    if (!m) return false;
    m.data.condition = Math.min(1, Math.max(0, condition));
    this.emit({ type: 'moduleDamaged', shipId: this.id, time: this.state.time, slotId, condition: m.data.condition });
    this.equipmentChanged(false);
    return true;
  }

  getModule(slotId: string): InstalledModule | undefined {
    return this.installed.get(slotId);
  }

  /** Serializable list of installed modules. */
  moduleList(): ModuleInstanceData[] {
    return [...this.installed.values()].map((m) => ({ ...m.data }));
  }

  /** slotId -> module definition id */
  loadout(): Record<string, string> {
    return Object.fromEntries(this.loadoutMap());
  }

  modulesOfType(type: ModuleType): InstalledModule[] {
    return [...this.installed.values()].filter((m) => m.def.type === type);
  }

  /** True when the module is enabled, intact and currently powered. */
  isModuleOperational(slotId: string): boolean {
    const m = this.installed.get(slotId);
    return !!m && isOperational(this, m);
  }

  // -------------------------------------------------------------------------
  // Flight controls
  // -------------------------------------------------------------------------

  setThrottle(v: number): void {
    this.state.controls.throttle = clamp1(v);
  }

  setStrafe(v: number): void {
    this.state.controls.strafe = clamp1(v);
  }

  setTurn(v: number): void {
    this.state.controls.turn = clamp1(v);
    if (Math.abs(v) > 0.01) this.state.controls.targetHeading = null;
  }

  /** Turns the ship automatically to the heading (rad); `null` returns to manual turning. */
  setTargetHeading(angle: number | null): void {
    this.state.controls.targetHeading = angle;
  }

  setFlightAssist(on: boolean): void {
    this.state.controls.flightAssist = on;
  }

  brake(on = true): void {
    this.state.controls.brake = on;
  }

  // -------------------------------------------------------------------------
  // Weapons
  // -------------------------------------------------------------------------

  /** World space aim point for turrets, rotating parts and mining lasers. */
  setAim(point: Vec2 | null): void {
    this.combat.aimPoint = point ? { ...point } : null;
  }

  get aimPoint(): Vec2 | null {
    return this.combat.aimPoint;
  }

  fireGroup(group: number, aim?: Vec2): FireResult[] {
    if (aim) this.setAim(aim);
    return this.combat.fireGroup(this, group);
  }

  fireSlot(slotId: string): FireResult | null {
    const m = this.installed.get(slotId);
    return m ? this.combat.fire(this, m) : null;
  }

  /** Switches all (or one) mining lasers on or off. Returns the number of affected lasers. */
  setMiningLaser(active: boolean, slotId?: string): number {
    return this.combat.setMiningLaser(this, active, slotId);
  }

  /** World muzzle position and direction of an external module. */
  muzzleOf(slotId: string): { origin: Vec2; direction: Vec2 } | null {
    const m = this.installed.get(slotId);
    return m ? this.combat.muzzle(this, m) : null;
  }

  // -------------------------------------------------------------------------
  // Damage and resources
  // -------------------------------------------------------------------------

  applyDamage(amount: number, type: DamageType = 'energy', opts: DamageOptions = {}): DamageResult {
    const r = this.combat.applyDamage(this, amount, type, opts);
    if (this.statsDirty) this.refreshStats(true);
    return r;
  }

  repairHull(amount = Infinity): number {
    if (this.state.destroyed) return 0;
    const add = Math.min(amount, this.stats.maxHull - this.state.hull);
    if (add <= 0) return 0;
    this.state.hull += add;
    this.emit({ type: 'hullRepaired', shipId: this.id, time: this.state.time, amount: add, hullFraction: this.state.hull / this.stats.maxHull });
    return add;
  }

  /** Restores module conditions to 100 %. */
  repairModules(): void {
    for (const m of this.installed.values()) m.data.condition = 1;
    this.equipmentChanged(false);
  }

  rechargeShield(amount = Infinity): void {
    const was = this.state.shield;
    this.state.shield = Math.min(this.stats.maxShield, this.state.shield + amount);
    if (was <= 0 && this.state.shield > 0) {
      this.combat.reset(this);
      this.emit({ type: 'shieldRestored', shipId: this.id, time: this.state.time });
    }
  }

  refuel(amount = Infinity): number {
    const add = Math.min(amount, this.stats.fuelCapacity - this.state.fuel);
    if (add <= 0) return 0;
    this.state.fuel += add;
    this.emit({ type: 'fuelChanged', shipId: this.id, time: this.state.time, fuel: this.state.fuel, delta: add, reason: 'refuel' });
    return add;
  }

  /** Fills hull, shield, energy and fuel completely and revives a destroyed ship. */
  resetResources(): void {
    const s = this.stats;
    Object.assign(this.state, { hull: s.maxHull, shield: s.maxShield, energy: s.energyCapacity, fuel: s.fuelCapacity, destroyed: false, shieldRegenDelay: 0 });
    this.combat.reset(this);
  }

  loadCargo(itemId: string, quantity: number, unitVolume = 1, unitMass = 1): CargoResult {
    const r = loadCargo(this, itemId, quantity, unitVolume, unitMass);
    if (this.statsDirty) this.refreshStats(true);
    return r;
  }

  unloadCargo(itemId: string, quantity: number): CargoResult {
    const r = unloadCargo(this, itemId, quantity);
    if (this.statsDirty) this.refreshStats(true);
    return r;
  }

  get cargoVolume(): number {
    return usedCargoVolume(this.state.cargo);
  }

  // -------------------------------------------------------------------------
  // Hyperjump
  // -------------------------------------------------------------------------

  prepareHyperjump(distance: number): HyperjumpResult {
    const st = this.state;
    const s = this.stats;
    if (st.destroyed) return jumpFail('destroyed', 'Das Schiff ist zerstört.');
    if (!(distance > 0)) return jumpFail('invalid', 'Ungültige Distanz.');
    if (st.hyperjump.phase !== 'idle') return jumpFail('busy', 'Ein Sprung wird bereits vorbereitet.');
    const drive = this.modulesOfType('hyperdrive')[0];
    if (!drive) return jumpFail('no-drive', 'Kein Hyperantrieb eingebaut.');
    if (!drive.data.enabled || drive.data.condition <= 0) return jumpFail('drive-offline', 'Der Hyperantrieb ist deaktiviert oder beschädigt.');
    if (distance > s.hyperRange + 1e-9) return jumpFail('out-of-range', `Reichweite ${s.hyperRange.toFixed(1)} Lj überschritten.`);
    if (distance * s.hyperFuelPerLy > st.fuel + 1e-9) return jumpFail('fuel', 'Nicht genug Treibstoff für den Sprung.');
    st.hyperjump = { phase: 'charging', progress: 0, distance };
    this.emit({ type: 'hyperjump', shipId: this.id, time: st.time, phase: 'charging', distance, progress: 0 });
    return { ok: true, code: 'ok', reason: '' };
  }

  cancelHyperjump(): boolean {
    const hj = this.state.hyperjump;
    if (hj.phase === 'idle') return false;
    this.emit({ type: 'hyperjump', shipId: this.id, time: this.state.time, phase: 'cancelled', distance: hj.distance, progress: hj.progress });
    this.state.hyperjump = { phase: 'idle', progress: 0, distance: 0 };
    return true;
  }

  /** Performs a prepared jump: consumes fuel and emits `hyperjump` (executed). Moving the ship is up to the game. */
  executeJump(): HyperjumpResult {
    const st = this.state;
    const hj = st.hyperjump;
    if (hj.phase !== 'ready') return jumpFail('not-ready', 'Der Hyperantrieb ist noch nicht bereit.');
    const fuel = hj.distance * this.stats.hyperFuelPerLy;
    if (fuel > st.fuel + 1e-9) return jumpFail('fuel', 'Nicht genug Treibstoff für den Sprung.');
    st.fuel = Math.max(0, st.fuel - fuel);
    this.emit({ type: 'fuelChanged', shipId: this.id, time: st.time, fuel: st.fuel, delta: -fuel, reason: 'jump' });
    this.emit({ type: 'hyperjump', shipId: this.id, time: st.time, phase: 'executed', distance: hj.distance, progress: 1 });
    st.hyperjump = { phase: 'idle', progress: 0, distance: 0 };
    return { ok: true, code: 'ok', reason: '' };
  }

  // -------------------------------------------------------------------------
  // Simulation
  // -------------------------------------------------------------------------

  /** Advances the simulation by `dt` seconds using fixed sub steps. Returns the number of steps. */
  update(dt: number): number {
    return this.clock.advance(dt, (step) => this.step(step));
  }

  /** Interpolation factor between the last two fixed steps. */
  get interpolation(): number {
    return this.clock.alpha;
  }

  /** Executes exactly one simulation step. */
  step(dt: number): void {
    const st = this.state;
    st.time += dt;
    if (this.statsDirty) this.refreshStats(true);
    this.energy.update(this, dt);
    this.movement.update(this, dt);
    this.combat.update(this, dt);
    this.updateHyperjump(dt);
    if (this.statsDirty) this.refreshStats(true);
  }

  /** Energy consumption and production of the last step in MW. */
  get energyFlow(): { production: number; consumption: number; shed: readonly string[] } {
    return { production: this.energy.lastProduction, consumption: this.energy.lastConsumption, shed: [...this.energy.shedSlots] };
  }

  // -------------------------------------------------------------------------
  // Visuals and persistence
  // -------------------------------------------------------------------------

  /** Renderer independent visual description: hull plus visible modules. */
  getVisualPlacements(opts: ComposeOptions = {}): ComponentPlacement[] {
    return composeShipVisual(this.definition, this.loadout(), this.registry, opts);
  }

  toData(): ShipInstanceData {
    const data: ShipInstanceData = {
      id: this.id,
      name: this.name,
      definition: this.definition,
      palette: this.palette,
      modules: this.moduleList(),
      state: structuredClone(this.state),
    };
    if (this.templateId) data.templateId = this.templateId;
    if (this.faction) data.faction = this.faction;
    return data;
  }

  /** Releases own event handlers (a shared bus is left untouched). The controller must not be used afterwards. */
  dispose(): void {
    if (this.ownsEvents) this.events.clear();
    this.installed.clear();
  }

  // -------------------------------------------------------------------------

  private loadoutMap(): Map<string, string> {
    const map = new Map<string, string>();
    for (const [k, m] of this.installed) map.set(k, m.def.id);
    return map;
  }

  private removeModule(slotId: string): ModuleInstanceData {
    const m = this.installed.get(slotId)!;
    this.installed.delete(slotId);
    delete this.state.modules[slotId];
    delete this.state.propulsion.thrusters[slotId];
    this.emit({ type: 'moduleRemoved', shipId: this.id, time: this.state.time, slotId, instanceId: m.data.instanceId, definitionId: m.def.id });
    return { ...m.data };
  }

  private equipmentChanged(structural = true): void {
    if (structural) this.emit({ type: 'equipmentChanged', shipId: this.id, time: this.state.time });
    this.refreshStats(true);
  }

  private refreshStats(emit: boolean): void {
    this.statsDirty = false;
    const s = computeStats(this.definition, this.installed.values(), cargoMass(this.state.cargo));
    this.cachedStats = s;
    const st = this.state;
    st.hull = Math.min(st.hull, s.maxHull);
    st.shield = Math.min(st.shield, s.maxShield);
    st.energy = Math.min(st.energy, s.energyCapacity);
    st.fuel = Math.min(st.fuel, s.fuelCapacity);
    if (emit) this.emit({ type: 'statsChanged', shipId: this.id, time: st.time });
  }

  private updateHyperjump(dt: number): void {
    const st = this.state;
    const hj = st.hyperjump;
    if (hj.phase !== 'charging') return;
    const drive = this.modulesOfType('hyperdrive')[0];
    if (!drive || st.destroyed) {
      this.cancelHyperjump();
      return;
    }
    if (!isOperational(this, drive)) return;
    hj.progress = Math.min(1, hj.progress + dt / Math.max(0.1, this.stats.hyperChargeTime));
    if (hj.progress >= 1) {
      hj.phase = 'ready';
      this.emit({ type: 'hyperjump', shipId: this.id, time: st.time, phase: 'ready', distance: hj.distance, progress: 1 });
    }
  }
}

/** Creates a ship controller from a template (factory shortcut). */
export function createShip(template: ShipTemplate, opts: ShipControllerOptions = {}): ShipController {
  return ShipController.fromTemplate(template, opts);
}

/** Helper for UIs: module definitions that fit into a slot of the ship. */
export function installableModules(ship: ShipController, slotId: string): ModuleDefinition[] {
  return [...ship.registry].filter((d) => ship.canInstall(slotId, d.id).ok);
}

const clamp1 = (v: number): number => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);
const jumpFail = (code: HyperjumpCode, reason: string): HyperjumpResult => ({ ok: false, code, reason });
