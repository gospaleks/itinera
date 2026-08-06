import { MastraStorageExporter, Observability } from '@mastra/observability';

/**
 * Minimal tracing: spans (agent run, model call, tool call, tripwire) persist
 * to `mastra_ai_spans` in PostgreSQL through the storage the Mastra instance
 * already carries. No external telemetry service — the thesis reads these
 * traces straight from the database for the native-vs-MCP tool comparison.
 *
 * `MastraStorageExporter` is the current name of what older Mastra docs call
 * `DefaultExporter` (deprecated alias, still exported). The sensitive-data
 * filter is on by default and stays on.
 */
export function createObservability(): Observability {
  return new Observability({
    configs: {
      default: {
        serviceName: 'itinera-agent',
        exporters: [new MastraStorageExporter()],
      },
    },
  });
}
