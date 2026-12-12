import test from 'node:test';
import assert from 'node:assert/strict';
import { Type, createModels, fauxProvider, fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai';
import { createMiningAgent } from './runtime.mjs';
import { createDiagnostics } from './diagnostics.mjs';
import { consumeNDJSON, progressLabel } from '../app/static/stream.mjs';
import { sendMessage } from '../app/static/assistant.mjs';

function setup(responses, options = {}) {
  const faux = fauxProvider();
  const models = createModels(); models.setProvider(faux.provider); faux.setResponses(responses);
  const logs = [];
  const runtime = createMiningAgent({ model: faux.getModel(), streamFn: models.streamSimple.bind(models), baseUrl: 'http://localhost:3000', diagnosticSink: row => logs.push(row), ...options });
  return { runtime, faux, logs };
}
const args = { entity_type: 'mine', entity_keyword: 'PRIVATE_ENTITY', year: 2024, report_type_name: '储量年报' };
const call = () => fauxAssistantMessage([fauxToolCall('query_report_status', args)], { stopReason: 'toolUse' });
const fetchImpl = async () => Response.json({ success: true, entity: { name: 'PRIVATE_ENTITY' }, data: { record_found: false, private: 'PRIVATE_RESULT' } });

test('diagnostics strictly allowlist fields and cannot break runtime', () => {
  const rows = [], trace = createDiagnostics({ sink: row => rows.push(row) });
  trace.record('model', { status: 'ok', tool: 'SECRET', input_tokens: 2, duration_ms: Infinity, prompt: 'SECRET', error: Error('SECRET'), context_chars: 'SECRET' });
  trace.record('SECRET', {});
  assert.equal(rows.length, 1);
  assert.deepEqual(Object.keys(rows[0]).sort(), ['event', 'request_id', 'stage', 'status', 'input_tokens'].sort());
  assert.doesNotMatch(JSON.stringify(rows), /SECRET/);
  assert.doesNotThrow(() => createDiagnostics({ sink() { throw Error('sink failed'); } }).record('request'));
});

test('real Pi stream emits safe progress before completion and logs each model/tool stage', async () => {
  const { runtime, logs } = setup([call(), fauxAssistantMessage('PRIVATE_ANSWER')], { fetchImpl });
  const progress = []; let resolved = false;
  const answer = await runtime.ask('PRIVATE_QUESTION', { onProgress(stage) { assert.equal(resolved, false); progress.push(stage); } });
  resolved = true;
  assert.equal(answer, 'PRIVATE_ANSWER');
  assert.deepEqual(progress, ['model_wait', 'model_generating', 'model_wait', 'model_generating', 'validating']);
  assert.equal(logs.filter(r => r.stage === 'model' && r.status === 'ok').length, 2);
  assert.equal(logs.filter(r => r.stage === 'first_delta').length, 2);
  assert.equal(logs.filter(r => r.stage === 'tool' && r.status === 'ok').length, 1);
  assert.equal(new Set(logs.map(r => r.request_id)).size, 1);
  assert.doesNotMatch(JSON.stringify(logs), /PRIVATE_|entity_keyword|arguments|baseUrl/);
  assert.ok(logs.at(-1).duration_ms >= 0);
  assert.equal(logs.at(-1).status, 'ok');
});

test('raw tool instructions and knowledge JSON never appear in progress', async () => {
  for (const raw of ['{"tool_calls":[{"arguments":"SECRET"}]}', '{"status":"supported","quotes":[{"source":"SECRET","text":"SECRET"}]}']) {
    const { runtime, logs } = setup([fauxAssistantMessage(raw)]);
    const progress = [];
    const answer = await runtime.ask('fixture', { onProgress: stage => progress.push(stage) });
    assert.doesNotMatch(answer, /SECRET|tool_calls|quotes/);
    assert.doesNotMatch(JSON.stringify([progress, logs]), /SECRET|quotes|arguments/);
  }
});

test('failed turns roll back completely; successful follow-up retains only committed history', async () => {
  const { runtime } = setup([
    fauxAssistantMessage('first'),
    fauxAssistantMessage('', { stopReason: 'error', errorMessage: 'PRIVATE_UPSTREAM' }),
    context => {
      const text = JSON.stringify(context.messages);
      assert.match(text, /first-question/); assert.doesNotMatch(text, /failed-question|PRIVATE_UPSTREAM/);
      return fauxAssistantMessage('next');
    },
  ]);
  await runtime.ask('first-question');
  const history = structuredClone(runtime.agent.state.messages);
  await assert.rejects(runtime.ask('failed-question'));
  assert.deepEqual(runtime.agent.state.messages, history);
  assert.equal(await runtime.ask('next-question'), 'next');
});

test('context guard blocks before provider and restores history without truncation', async () => {
  const { runtime, faux, logs } = setup([fauxAssistantMessage('unused')], { maxContextChars: 1 });
  const history = structuredClone(runtime.agent.state.messages);
  await assert.rejects(runtime.ask('fixture'), { code: 'CONTEXT_LIMIT' });
  assert.equal(faux.state.callCount, 0);
  assert.deepEqual(runtime.agent.state.messages, history);
  assert.ok(logs.some(r => r.stage === 'context' && r.status === 'blocked'));
});

test('context guard rechecks large tool evidence before another model request', async () => {
  const { runtime, faux } = setup([call(), fauxAssistantMessage('unused')], {
    maxContextChars: 30_000,
    fetchImpl: async () => Response.json({ success: true, entity: {}, data: { record_found: false, large: 'x'.repeat(40_000) } }),
  });
  const history = structuredClone(runtime.agent.state.messages);
  await assert.rejects(runtime.ask('fixture'), { code: 'CONTEXT_LIMIT' });
  assert.equal(faux.state.callCount, 1);
  assert.deepEqual(runtime.agent.state.messages, history);
});

test('runtime turn limit also protects CLI without changing successful context', async () => {
  const { runtime, faux } = setup([fauxAssistantMessage('first'), fauxAssistantMessage('unused')], { maxConversationTurns: 1 });
  await runtime.ask('fixture');
  const history = structuredClone(runtime.agent.state.messages);
  await assert.rejects(runtime.ask('second'), { code: 'CONTEXT_LIMIT' });
  assert.equal(faux.state.callCount, 1); assert.deepEqual(runtime.agent.state.messages, history);
});

test('repeated requests remain uncached but are measured; original four-call limit is preserved', async () => {
  let requests = 0;
  const { runtime, logs } = setup(Array.from({ length: 6 }, call), { fetchImpl: async (...args) => { requests++; return fetchImpl(...args); } });
  const history = structuredClone(runtime.agent.state.messages);
  await assert.rejects(runtime.ask('fixture'), /上限/);
  assert.equal(requests, 4);
  assert.ok(logs.at(-1).duplicate_calls >= 3);
  assert.ok(logs.some(r => r.stage === 'tool_limit'));
  assert.deepEqual(runtime.agent.state.messages, history);
});

test('throwing diagnostic and progress observers do not change answers', async () => {
  const { runtime } = setup([fauxAssistantMessage('ok')], { diagnosticSink() { throw Error('SECRET'); } });
  assert.equal(await runtime.ask('fixture', { onProgress() { throw Error('SECRET'); } }), 'ok');
});

test('provider exceptions never escape runtime or enter diagnostic logs', async () => {
  const { runtime, logs } = setup([], { streamFn() { throw Error('PRIVATE_PROVIDER_CREDENTIAL'); } });
  await assert.rejects(runtime.ask('PRIVATE_QUESTION'), error => !error.message.includes('PRIVATE_') && error.message.includes('未完成'));
  assert.doesNotMatch(JSON.stringify(logs), /PRIVATE_/);
});

test('retrieval gets separate timing without logging query or retrieved text', async () => {
  const { runtime, logs } = setup([
    fauxAssistantMessage([fauxToolCall('search_knowledge', { query: 'PRIVATE_QUERY' })], { stopReason: 'toolUse' }),
    fauxAssistantMessage('{"status":"insufficient","quotes":[]}'),
  ], { knowledgeTool: {
    name: 'search_knowledge', description: 'fixture', parameters: Type.Object({ query: Type.String() }),
    async execute() { return { content: [{ type: 'text', text: JSON.stringify({ matches: [], query: 'PRIVATE_QUERY' }) }], details: {} }; },
  } });
  await runtime.ask('fixture');
  assert.deepEqual(logs.filter(row => row.stage === 'retrieval').map(row => row.status), ['start', 'ok']);
  assert.doesNotMatch(JSON.stringify(logs), /PRIVATE_QUERY|matches/);
});

test('abort rolls back history, rejects overlapping asks, and leaves next request usable', async () => {
  let release, entered;
  const gate = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { entered = resolve; });
  const { runtime, logs } = setup([async () => { entered(); await gate; return fauxAssistantMessage('discard'); }, fauxAssistantMessage('next')]);
  const history = structuredClone(runtime.agent.state.messages);
  const pending = runtime.ask('aborted-question');
  await started;
  await assert.rejects(runtime.ask('overlap'), /处理中/);
  runtime.agent.abort(); release();
  await assert.rejects(pending);
  assert.deepEqual(runtime.agent.state.messages, history);
  assert.equal(logs.at(-1).status, 'aborted');
  assert.equal(await runtime.ask('next-question'), 'next');
  assert.equal(new Set(logs.map(row => row.request_id)).size, 2);
});

function stream(text) {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({ start(controller) { for (const byte of bytes) controller.enqueue(Uint8Array.of(byte)); controller.close(); } });
}

test('shared parser handles split UTF-8, CRLF, multiple events and final line without newline', async () => {
  const rows = [], body = stream('\r\n{"type":"progress","stage":"model_wait"}\r\n{"type":"answer","text":"中文🙂"}');
  await consumeNDJSON(body, row => rows.push(row));
  assert.deepEqual(rows, [{ type: 'progress', stage: 'model_wait' }, { type: 'answer', text: '中文🙂' }]);
  assert.equal(body.locked, false);
  assert.equal(progressLabel('SECRET'), '');
});

test('shared parser cancels and releases reader on malformed JSON and consumer failure', async () => {
  for (const badJSON of [true, false]) {
    let cancelled = false;
    const body = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(badJSON ? 'oops\n' : '{}\n')); }, cancel() { cancelled = true; } });
    await assert.rejects(consumeNDJSON(body, () => { throw Error('consumer'); }));
    assert.equal(cancelled, true); assert.equal(body.locked, false);
  }
});

test('H5 consumes live progress before final answer and rejects truncated/error streams', async t => {
  const original = globalThis.fetch; t.after(() => { globalThis.fetch = original; });
  let controller;
  globalThis.fetch = async () => new Response(new ReadableStream({ start(c) { controller = c; } }), { headers: { 'content-type': 'application/x-ndjson' } });
  let notify; const seen = new Promise(resolve => { notify = resolve; });
  const pending = sendMessage({ question: 'fixture', onProgress: notify });
  await Promise.resolve();
  controller.enqueue(new TextEncoder().encode('{"type":"progress","stage":"model_generating"}\n'));
  assert.match(await seen, /生成/);
  controller.enqueue(new TextEncoder().encode('{"type":"answer","text":"核验后答案"}\n')); controller.close();
  assert.deepEqual(await pending, { text: '核验后答案' });
  for (const [body, expected] of [['{"type":"heartbeat"}\n', /连接中断/], ['{"type":"error","error":"fixture-error"}\n', /fixture-error/]]) {
    globalThis.fetch = async () => new Response(stream(body), { headers: { 'content-type': 'application/x-ndjson' } });
    await assert.rejects(sendMessage({ question: 'fixture' }), expected);
  }
});
