export type DependencyStatus = 'up' | 'down';

export interface HealthStatus {
  status: 'ok' | 'error';
  app: 'up';
  dependencies: {
    postgresql: { status: DependencyStatus };
    kafka: { status: DependencyStatus };
  };
}

export interface ReadinessStatus extends HealthStatus {
  checks: { orderBooks: 'ready' | 'rebuilding' };
}
