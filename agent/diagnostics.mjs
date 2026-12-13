import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

const stages = new Set(['request', 'model', 'first_delta', 'tool', 'retrieval', 'context', 'validation', 'tool_limit', 'turn_limit', 'tool_policy']);
const tools = new Set(['query_entity', 'query_relations', 'query_report_status', 'check_report_deadline', 'search_knowledge']);
const statuses = new Set(['start', 'ok', 'error', 'aborted', 'blocked']);
const numeric = ['duration_ms', 'round', 'messages', 'context_chars', 'input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens', 'tool_calls', 'duplicate_calls', 'blocked_calls', 'business_results', 'knowledge_results', 'failed_results', 'hit_count'];

const enums = {
  result_kind: new Set(['unavailable', 'knowledge_hits', 'knowledge_empty', 'no_record', 'report_record', 'business_result']),
  delta_kind: new Set(['text_delta', 'thinking_delta', 'toolcall_delta']),
  policy: new Set(['status', 'deadline', 'knowledge', 'unrestricted']),
  validation_branch: new Set(['report_conditions', 'business_text', 'instruction_guard', 'business_recovery', 'knowledge']),
  outcome: new Set(['clarification', 'error', 'unverified', 'refused', 'partial', 'business_recovered', 'knowledge_grounded']),
  reason_code: new Set(['internal_only', 'missing_year', 'outside_task', 'not_semantically_validated', 'tool_instruction', 'knowledge_payload_on_business', 'no_report_evidence', 'no_knowledge_evidence', 'knowledge_validation_failed', 'verbatim_evidence', 'invalid_knowledge_json', 'model_insufficient', 'invalid_knowledge_quotes', 'knowledge_quote_mismatch']),
};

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
      for (const [key, allowed] of Object.entries(enums)) if (allowed.has(fields[key])) record[key] = fields[key];
      for (const key of numeric) {
        if (typeof fields[key] === 'number' && Number.isFinite(fields[key]) && fields[key] >= 0) record[key] = Math.round(fields[key] * 100) / 100;
      }
      try { sink(record); } catch { /* Observability must not break a query. */ }
    },
  };
}
