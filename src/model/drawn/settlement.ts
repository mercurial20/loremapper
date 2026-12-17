export const ROLES = ['capital', 'market', 'seaport', 'riverport', 'crossing', 'citadel', 'mining', 'craft', 'sacred', 'farming', 'oasis', 'caravan', 'frontier', 'pass'] as const;
export type Role = typeof ROLES[number];
export type Resource = 'fish' | 'grain' | 'timber' | 'ore' | 'herds' | 'water';
export type RoadUse = 'imperial' | 'royal' | 'trade' | 'regional' | 'local' | 'forest' | 'mountain' | 'caravan' | 'shipping' | 'navigation';
export type CrossingKind = 'ford' | 'timber' | 'stone' | 'pontoon' | 'ferry' | 'boat' | 'suspension' | 'monumental';
export interface SettlementInfo {
  role: Role;
  resource: Resource;
  people: number;
  polity?: string;
  /** Minimum scale at which an unmodified marker is useful, metres per pixel. */
  showAt: number;
  seed: number;
  pending?: boolean;
  original?: string;
  vocation?: Role;
  /** A feature verified on the finished network, used when naming a place. */
  feature?: 'bridge' | 'ford' | 'port' | 'brook' | 'cross' | 'hill' | 'wood';
}
