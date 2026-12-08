import type { SizeClass } from './size';

export type ShipRole =
  | 'interceptor'
  | 'bomber'
  | 'corvette'
  | 'frigate'
  | 'destroyer'
  | 'battleship'
  | 'carrier'
  | 'courier'
  | 'scout'
  | 'miner'
  | 'freighter'
  | 'bulkFreighter';

export interface RoleInfo {
  readonly id: ShipRole;
  readonly label: string;
  readonly category: 'combat' | 'civil' | 'utility';
  /** Typical sizes; generation works for every size class, these are only defaults. */
  readonly typicalSizes: readonly SizeClass[];
  /** Position (0..1) within the size class length range. */
  readonly lengthBias: number;
}

export const ROLE_INFO: Readonly<Record<ShipRole, RoleInfo>> = {
  interceptor: { id: 'interceptor', label: 'Abfangjäger', category: 'combat', typicalSizes: ['S', 'M'], lengthBias: 0.3 },
  bomber: { id: 'bomber', label: 'Bomber', category: 'combat', typicalSizes: ['S', 'M'], lengthBias: 0.65 },
  corvette: { id: 'corvette', label: 'Korvette', category: 'combat', typicalSizes: ['M'], lengthBias: 0.45 },
  frigate: { id: 'frigate', label: 'Fregatte', category: 'combat', typicalSizes: ['M', 'L'], lengthBias: 0.75 },
  destroyer: { id: 'destroyer', label: 'Zerstörer', category: 'combat', typicalSizes: ['L'], lengthBias: 0.55 },
  battleship: { id: 'battleship', label: 'Schlachtschiff', category: 'combat', typicalSizes: ['L', 'H'], lengthBias: 0.8 },
  carrier: { id: 'carrier', label: 'Trägerschiff', category: 'combat', typicalSizes: ['L', 'H'], lengthBias: 0.75 },
  courier: { id: 'courier', label: 'Kurier', category: 'civil', typicalSizes: ['S', 'M'], lengthBias: 0.4 },
  scout: { id: 'scout', label: 'Erkundungsschiff', category: 'utility', typicalSizes: ['S', 'M'], lengthBias: 0.35 },
  miner: { id: 'miner', label: 'Bergbauschiff', category: 'utility', typicalSizes: ['M', 'L'], lengthBias: 0.5 },
  freighter: { id: 'freighter', label: 'Frachter', category: 'civil', typicalSizes: ['M', 'L'], lengthBias: 0.55 },
  bulkFreighter: { id: 'bulkFreighter', label: 'Großfrachter', category: 'civil', typicalSizes: ['L', 'H'], lengthBias: 0.85 },
};

export const SHIP_ROLES = Object.keys(ROLE_INFO) as ShipRole[];

export function isShipRole(v: unknown): v is ShipRole {
  return typeof v === 'string' && v in ROLE_INFO;
}
