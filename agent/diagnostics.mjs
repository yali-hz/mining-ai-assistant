import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

const stages = new Set(['request', 'model', 'first_delta', 'tool', 'retrieval', 'context', 'validation', 'tool_limit', 'turn_limit']);
const tools = new Set(['query_entity', 'query_relations', 'query_report_status', 'check_report_deadline', 'search_knowledge']);
const statuses = new Set(['start', 'ok', 'error', 'aborted', 'blocked']);
const numeric = ['duration_ms', 'round', 'messages', 'context_chars', 'input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens', 'tool_calls', 'duplicate_calls'];

// Deliberately construct records from an allowlist. Never spread events/errors/options.
export function createDiagnostics({ sink = record => console.info(JSON.stringify(record)), now = () => performance.now() } = {}) {
  const requestId = randomUUID();
  return {
    now,
    record(stage, fields = {}) {
      if (!stages.has(stage)) return;
      const record = { event: 'mining_stage', request_id: requestId, stage };
      if (statuses.has(fields.status)) record.status = fields.status;
      if (tools.has(fields.tool)) record.tool = fields.tool;
      for (const key of numeric) {
        if (typeof fields[key] === 'number' && Number.isFinite(fields[key]) && fields[key] >= 0) record[key] = Math.round(fields[key] * 100) / 100;
      }
      try { sink(record); } catch { /* Observability must not break a query. */ }
    },
  };
}
