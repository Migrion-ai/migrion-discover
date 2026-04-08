export type DiscoveryScope = 'service-map' | 'endpoint-inventory' | 'dependency-map';

export interface Endpoint {
  id: string;
  path: string;
  method: string;
  ownerTeam: string;
  environment: string;
  source: 'csv' | 'repo';
}

export interface Dependency {
  name: string;
  version?: string;
  type: 'runtime' | 'dev' | 'peer';
  source: 'package.json' | 'requirements.txt' | 'go.mod' | 'pom.xml' | 'gemfile' | 'other';
}

export interface DiscoveredService {
  id: string;
  name: string;
  workspaceId: string;
  endpoints: Endpoint[];
  dependencies: Dependency[];
  discoveredAt: string;
}
