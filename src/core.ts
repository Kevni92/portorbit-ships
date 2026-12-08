/**
 * Renderer independent core: data model, component library, generator, systems,
 * ship controller and serialization. Importing this entry never loads PixiJS.
 */
export * from './core/math/vec2';
export * from './core/math/polygon';
export { Rng, hashSeed, hashString } from './core/math/rng';

export * from './core/model/size';
export * from './core/model/roles';
export * from './core/model/palette';
export * from './core/model/families';
export * from './core/model/module';
export * from './core/model/component';
export * from './core/model/ship';

export * from './core/events/EventBus';
export * from './core/events/events';

export * from './core/registry/ModuleRegistry';
export * from './core/registry/defaultModules';

export * from './core/components/ComponentLibrary';
export { DEFAULT_BUILDERS, engineDimensions, type BuildContext, type BuildResult, type ComponentBuilder } from './core/components/builders';

export * from './core/generator/blueprint';
export * from './core/generator/compose';
export * from './core/generator/ShipGenerator';
export * from './core/generator/templates';

export * from './core/systems/EquipmentSystem';
export * from './core/systems/CombatSystem';
export * from './core/systems/CargoSystem';
export { EnergySystem, moduleDemand } from './core/systems/EnergySystem';
export { MovementSystem } from './core/systems/MovementSystem';
export { FixedStepClock } from './core/systems/FixedStepClock';
export type { ShipContext } from './core/systems/context';

export * from './core/controller/ShipController';
export * from './core/serialization/index';
