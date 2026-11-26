export interface ProcessMetricsSnapshot {
  counters: Record<string, number>;
  gauges: Record<string, number>;
}
