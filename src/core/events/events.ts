import type { Vec2 } from '../math/vec2';
import type { ModuleType } from '../model/module';
import type { HyperjumpPhase } from '../model/ship';

export type DamageType = 'energy' | 'kinetic' | 'explosive' | 'collision';

interface Base<T extends string> {
  type: T;
  shipId: string;
  time: number;
}

export interface ModuleInstalledEvent extends Base<'moduleInstalled'> {
  slotId: string;
  instanceId: string;
  definitionId: string;
}
export interface ModuleRemovedEvent extends Base<'moduleRemoved'> {
  slotId: string;
  instanceId: string;
  definitionId: string;
}
export interface ModuleToggledEvent extends Base<'moduleToggled'> {
  slotId: string;
  enabled: boolean;
}
export interface ModulePowerEvent extends Base<'modulePowerChanged'> {
  slotId: string;
  powered: boolean;
  reason: 'shortage' | 'restored' | 'online' | 'disabled' | 'damaged';
}
export interface StatsChangedEvent extends Base<'statsChanged'> {}
export interface EquipmentChangedEvent extends Base<'equipmentChanged'> {}
export interface EnergyShortageEvent extends Base<'energyShortage'> {
  deficit: number;
  shedSlots: string[];
}

export interface WeaponFiredEvent extends Base<'weaponFired'> {
  shotId: string;
  slotId: string;
  weaponType: ModuleType;
  group: number;
  /** World space muzzle position. */
  origin: Vec2;
  /** Normalized world direction. */
  direction: Vec2;
  /** Requested aim point (world). */
  aim: Vec2;
  damage: number;
  damageType: DamageType;
  range: number;
  /** 0 = instant beam. */
  projectileSpeed: number;
  /** Ship velocity at the moment of firing (projectiles inherit it). */
  inheritVelocity: Vec2;
  size: string;
}
export interface WeaponFireFailedEvent extends Base<'weaponFireFailed'> {
  slotId: string;
  reason: 'cooldown' | 'energy' | 'disabled' | 'arc' | 'destroyed';
}
export interface MiningLaserEvent extends Base<'miningLaser'> {
  slotId: string;
  active: boolean;
  origin: Vec2;
  target: Vec2;
}
export interface MiningTickEvent extends Base<'miningTick'> {
  slotId: string;
  origin: Vec2;
  target: Vec2;
  /** Mining amount produced this tick (rate * dt * condition). The game decides the actual yield. */
  amount: number;
  range: number;
}

export interface ShieldHitEvent extends Base<'shieldHit'> {
  /** Impact point on the shield ellipse, ship local. */
  localPoint: Vec2;
  worldPoint: Vec2;
  absorbed: number;
  shieldFraction: number;
  shotId?: string;
}
export interface ShieldCollapsedEvent extends Base<'shieldCollapsed'> {}
export interface ShieldRestoredEvent extends Base<'shieldRestored'> {}
export interface HullHitEvent extends Base<'hullHit'> {
  localPoint: Vec2;
  worldPoint: Vec2;
  damage: number;
  hullFraction: number;
  damageType: DamageType;
  shotId?: string;
}
export interface ModuleDamagedEvent extends Base<'moduleDamaged'> {
  slotId: string;
  condition: number;
}
export interface HullRepairedEvent extends Base<'hullRepaired'> {
  amount: number;
  hullFraction: number;
}
export interface ShipDestroyedEvent extends Base<'shipDestroyed'> {
  worldPoint: Vec2;
  radius: number;
  sourceId?: string;
}

export interface FuelEvent extends Base<'fuelChanged'> {
  fuel: number;
  delta: number;
  reason: 'refuel' | 'jump' | 'depleted';
}
export interface CargoEvent extends Base<'cargoChanged'> {
  itemId: string;
  delta: number;
  quantity: number;
  usedVolume: number;
}
export interface CargoRejectedEvent extends Base<'cargoRejected'> {
  itemId: string;
  requested: number;
  accepted: number;
  reason: 'capacity' | 'insufficient';
}
export interface HyperjumpEvent extends Base<'hyperjump'> {
  phase: HyperjumpPhase | 'cancelled' | 'executed';
  distance: number;
  progress: number;
}

export interface ShipEventMap {
  moduleInstalled: ModuleInstalledEvent;
  moduleRemoved: ModuleRemovedEvent;
  moduleToggled: ModuleToggledEvent;
  modulePowerChanged: ModulePowerEvent;
  statsChanged: StatsChangedEvent;
  equipmentChanged: EquipmentChangedEvent;
  energyShortage: EnergyShortageEvent;
  weaponFired: WeaponFiredEvent;
  weaponFireFailed: WeaponFireFailedEvent;
  miningLaser: MiningLaserEvent;
  miningTick: MiningTickEvent;
  shieldHit: ShieldHitEvent;
  shieldCollapsed: ShieldCollapsedEvent;
  shieldRestored: ShieldRestoredEvent;
  hullHit: HullHitEvent;
  moduleDamaged: ModuleDamagedEvent;
  hullRepaired: HullRepairedEvent;
  shipDestroyed: ShipDestroyedEvent;
  fuelChanged: FuelEvent;
  cargoChanged: CargoEvent;
  cargoRejected: CargoRejectedEvent;
  hyperjump: HyperjumpEvent;
}

export type ShipEvent = ShipEventMap[keyof ShipEventMap];
export type ShipEventType = keyof ShipEventMap;
