import type { ComponentParams, ComponentPlacement } from '../model/component';
import { Z } from '../model/component';
import type { ModuleDefinition, SlotKind } from '../model/module';
import type { ModuleSlot, ShipDefinition } from '../model/ship';
import type { ModuleRegistry } from '../registry/ModuleRegistry';
import { slotComponentRotation } from './blueprint';

export interface ComposeOptions {
  /** Draw hardpoint adapters for empty external slots (default true). */
  showEmptyMounts?: boolean;
}

/** Installed modules either as slot -> definition map or as module instance list. */
export type InstalledModules = Record<string, string> | Iterable<{ slotId: string; definitionId: string }>;

const SLOT_Z: Record<SlotKind, number> = {
  engine: Z.engines,
  thruster: Z.thrusters,
  weapon: Z.module,
  turret: Z.turret,
  utility: Z.module,
  hangar: Z.module,
  internal: Z.module,
};

function toMap(installed: InstalledModules): Map<string, string> {
  const map = new Map<string, string>();
  if (Symbol.iterator in Object(installed)) {
    for (const m of installed as Iterable<{ slotId: string; definitionId: string }>) map.set(m.slotId, m.definitionId);
  } else {
    for (const [k, v] of Object.entries(installed as Record<string, string>)) map.set(k, v);
  }
  return map;
}

/** Visual placement for a module installed into a slot, or null for invisible modules. */
export function modulePlacement(def: ShipDefinition, slot: ModuleSlot, module: ModuleDefinition): ComponentPlacement | null {
  if (!slot.external || !module.visual) return null;
  const params: ComponentParams = { ...(module.visual.params ?? {}), family: def.manufacturer };
  let family = module.visual.component;
  if (slot.kind === 'turret') {
    family = 'turret';
    params['weapon'] = module.type;
  }
  return {
    family: family as ComponentPlacement['family'],
    size: module.size,
    params,
    x: slot.x,
    y: slot.y,
    rotation: slotComponentRotation(slot.kind, slot.angle),
    z: SLOT_Z[slot.kind],
    slotId: slot.id,
  };
}

/** Adapter shown on empty external slots. */
export function emptySlotPlacement(def: ShipDefinition, slot: ModuleSlot): ComponentPlacement | null {
  if (!slot.external || slot.kind === 'thruster') return null;
  return {
    family: 'mount',
    size: slot.size,
    params: { family: def.manufacturer },
    x: slot.x,
    y: slot.y,
    rotation: 0,
    z: Z.mount,
    slotId: slot.id,
  };
}

/**
 * Combines the static hull with the visible parts of the installed modules. The result
 * is renderer independent; the Pixi layer turns it into cached graphics.
 */
export function composeShipVisual(
  def: ShipDefinition,
  installed: InstalledModules,
  registry: ModuleRegistry,
  opts: ComposeOptions = {},
): ComponentPlacement[] {
  const map = toMap(installed);
  const out: ComponentPlacement[] = [...def.visual.hull];
  for (const slot of def.slots) {
    if (!slot.external) continue;
    const id = map.get(slot.id);
    const module = id ? registry.get(id) : undefined;
    let p: ComponentPlacement | null = null;
    if (module) p = modulePlacement(def, slot, module);
    else if (opts.showEmptyMounts !== false && slot.kind !== 'engine') p = emptySlotPlacement(def, slot);
    if (p) out.push(p);
  }
  return out.sort((a, b) => a.z - b.z);
}
