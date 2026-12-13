import test from 'node:test';
import assert from 'node:assert/strict';
import { createModels, fauxProvider, fauxAssistantMessage as msg, fauxToolCall } from '@earendil-works/pi-ai';
import { createMiningAgent } from './runtime.mjs';
const args = { entity_type: 'mine', entity_keyword: 'PRIVATE_MINE', year: 2024, report_type_name: '储量年报' };
const call = name => msg([fauxToolCall(name, name === 'search_knowledge' ? { query: 'PRIVATE_QUERY' } : args)], { stopReason: 'toolUse' });
function setup(responses, options = {}) {
  const faux = fauxProvider(), models = createModels(); models.setProvider(faux.provider); faux.setResponses(responses);
  const logs = [], requests = [];
  const runtime = createMiningAgent({ model: faux.getModel(), streamFn: models.streamSimple.bind(models), baseUrl: 'http://localhost:3000', diagnosticSink: r => logs.push(r),
    fetchImpl: async (_url, options) => { requests.push(JSON.parse(options.body)); return Response.json({ success: true, entity: { name: 'PRIVATE_MINE' }, data: { record_found: true, year: 2024, report_type_name: '储量年报', status: 'submitted', due_date: '2025-03-31', submitted_at: '2025-03-24' } }); }, ...options });
  return { runtime, logs, requests };
}
test('F02: business evidence survives mistaken knowledge insufficient payload', async () => {
  const { runtime, logs } = setup([call('check_report_deadline'), msg('{"status":"insufficient","quotes":[]}')]);
  const answer = await runtime.ask('PRIVATE_MINE2024年储量年报是否按时提交？');
  assert.match(answer, /PRIVATE_MINE/); assert.match(answer, /已按时提交/); assert.match(answer, /2025-03-24/);
  assert.doesNotMatch(answer, /检索材料不足|quotes/);
  assert.equal(logs.at(-1).outcome, 'business_recovered');
  assert.doesNotMatch(JSON.stringify(logs), /PRIVATE_|2025-03-24|entity_keyword/);
});
test('status-only query blocks deadline expansion before business request', async () => {
  const { runtime, logs, requests } = setup([call('check_report_deadline'), call('query_report_status'), msg('已提交。')]);
  await runtime.ask('PRIVATE_MINE2024年储量年报提交了吗？');
  assert.equal(requests.length, 1);
  assert.ok(logs.some(r => r.stage === 'tool_policy' && r.tool === 'check_report_deadline' && r.status === 'blocked'));
});
test('year-only follow-up inherits status task, not unsolicited deadline task', async () => {
  const { runtime, logs, requests } = setup([call('query_report_status'), msg('已提交。'), call('check_report_deadline'), call('query_report_status'), msg('已提交。')]);
  await runtime.ask('PRIVATE_MINE2023年储量年报提交了吗？');
  await runtime.ask('那2024年的呢？');
  assert.equal(requests.length, 2);
  assert.ok(logs.some(r => r.stage === 'tool_policy' && r.policy === 'status' && r.status === 'blocked'));
});
test('overdue query blocks redundant status lookup', async () => {
  const { runtime, requests, logs } = setup([call('query_report_status'), call('check_report_deadline'), msg('已按时提交。')]);
  await runtime.ask('PRIVATE_MINE2024年储量年报逾期了吗？');
  assert.equal(requests.length, 1); assert.ok(logs.some(r => r.stage === 'tool_policy' && r.tool === 'query_report_status'));
});
test('knowledge refusal records outcome separately from transport success', async () => {
  const { runtime, logs } = setup([msg('{"status":"insufficient","quotes":[]}')]);
  await runtime.ask('储量年报有哪些材料要求？');
  assert.equal(logs.at(-1).status, 'ok'); assert.equal(logs.at(-1).outcome, 'refused');
  assert.ok(logs.some(r => r.stage === 'validation' && r.reason_code === 'no_knowledge_evidence'));
});
import { reportPolicy, toolAllowed, recoverReportAnswer } from './report-boundaries.mjs';
import { knowledgeFailureReason } from './grounding.mjs';
import { createDiagnostics } from './diagnostics.mjs';
const evidenceMessage = (data, name = 'PRIVATE_MINE', extra = {}) => ({ role: 'toolResult', toolName: 'check_report_deadline', content: [{ type: 'text', text: JSON.stringify({ success: true, entity: { name }, data, ...extra }) }] });
test('recovery preserves two distinct report outcomes and dates without claiming full coverage', () => {
  const common = { record_found: true, year: 2024, report_type_name: '储量年报', due_date: '2025-03-31' };
  const result = recoverReportAnswer([
    evidenceMessage({ ...common, submitted_at: '2025-03-24' }, 'PRIVATE_A', { assessment: { decision: 'submitted_on_time' } }),
    evidenceMessage({ ...common, submitted_at: '2025-04-06' }, 'PRIVATE_B', { assessment: { decision: 'late_submitted' } }),
  ]);
  assert.match(result, /PRIVATE_A.*已按时提交.*2025-03-24/); assert.match(result, /PRIVATE_B.*已逾期补交.*2025-04-06/);
  assert.match(result, /不代表全量核查/); assert.doesNotMatch(result, /整体合规通过|全部按时/);
});
test('missing, failed and malformed report evidence cannot turn into overdue conclusions', () => {
  assert.match(recoverReportAnswer([evidenceMessage({ record_found: false, year: 2024, report_type_name: '储量年报' })]), /未找到.*无法判断/);
  assert.equal(recoverReportAnswer([{ ...evidenceMessage({ record_found: false }), isError: true }]), null);
  assert.equal(recoverReportAnswer([evidenceMessage({ record_found: true, year: 2024 })]), null);
  assert.equal(recoverReportAnswer([{ toolName: 'query_entity', content: [] }]), null);
});
test('classification stays conservative for concrete dates, mixed tasks and changed subjects', () => {
  assert.equal(reportPolicy('储量年报要求什么时候交？'), 'knowledge');
  assert.equal(reportPolicy('某矿2024年储量年报截止日期是什么？'), 'unrestricted');
  assert.equal(reportPolicy('某矿2024年储量年报提交了吗，以及通用报送规则？'), 'unrestricted');
  assert.equal(reportPolicy('某矿面积多少？', 'status'), 'unrestricted');
  assert.equal(reportPolicy('那2024年的呢？', 'status'), 'status');
  assert.equal(toolAllowed('knowledge', 'query_report_status'), false);
});
test('general rule query blocks concrete report lookup and fails closed without retrieval', async () => {
  const { runtime, requests, logs } = setup([call('query_report_status'), msg('{"status":"insufficient","quotes":[]}')]);
  const answer = await runtime.ask('储量年报通用报送期限是什么？');
  assert.equal(requests.length, 0); assert.match(answer, /检索材料不足/);
  assert.equal(logs.at(-1).blocked_calls, 1);
});
test('task projection hides unrelated tools without mutating stored history', async () => {
  const { runtime } = setup([context => {
    const system = context.messages.find(m => m.role === 'system');
    assert.match(system.sections.report_task, /只查询报告提交状态/);
    assert.ok(!system.toolsAdded.some(t => ['check_report_deadline', 'search_knowledge'].includes(t.name)));
    return msg('请补充矿山名称。');
  }]);
  await runtime.ask('2024年储量年报提交了吗？');
  assert.equal(runtime.agent.state.messages[0].sections?.report_task, undefined);
  assert.ok(runtime.agent.state.messages[0].toolsAdded.some(t => t.name === 'search_knowledge'));
});
test('business-only refusal without successful tools is not mislabelled knowledge shortage', async () => {
  const { runtime, logs } = setup([msg('{"status":"insufficient","quotes":[]}')]);
  assert.doesNotMatch(await runtime.ask('某矿2024年储量年报是否按时提交？'), /检索材料不足/);
  assert.equal(logs.at(-1).outcome, 'refused');
});
test('knowledge diagnostic reasons distinguish failure modes without exposing contents', () => {
  const evidence = [{ matches: [{ source: 'PRIVATE_SOURCE', content: 'PRIVATE_DOCUMENT' }] }];
  assert.equal(knowledgeFailureReason('{}', []), 'no_knowledge_evidence');
  assert.equal(knowledgeFailureReason('invalid', evidence), 'invalid_knowledge_json');
  assert.equal(knowledgeFailureReason('{"status":"insufficient"}', evidence), 'model_insufficient');
  assert.equal(knowledgeFailureReason('{"status":"supported","quotes":[]}', evidence), 'invalid_knowledge_quotes');
  assert.equal(knowledgeFailureReason('{"status":"supported","quotes":[{"source":"PRIVATE_SOURCE","text":"bad"}]}', evidence), 'knowledge_quote_mismatch');
  const rows = [], logger = createDiagnostics({ sink: r => rows.push(r) });
  logger.record('validation', { outcome: 'PRIVATE_ANSWER', reason_code: 'PRIVATE_REASON', validation_branch: 'PRIVATE_BRANCH', policy: 'PRIVATE_QUERY', delta_kind: 'PRIVATE_TEXT' });
  assert.doesNotMatch(JSON.stringify(rows), /PRIVATE/);
});
import { createKnowledgeTool } from './knowledge-tool.mjs';
test('mixed query preserves business records when knowledge evidence is unavailable', async () => {
  const { runtime, logs } = setup([call('check_report_deadline'), call('search_knowledge'), msg('{"status":"insufficient","quotes":[]}')], {
    knowledgeTool: { ...createKnowledgeTool(), execute: async () => ({ content: [{ type: 'text', text: '{"matches":[]}' }] }) },
  });
  const answer = await runtime.ask('PRIVATE_MINE2024年储量年报是否按时提交，以及有哪些材料要求？');
  assert.match(answer, /已按时提交/); assert.match(answer, /知识部分：.*检索材料不足/);
  assert.equal(logs.at(-1).outcome, 'partial');
  assert.ok(logs.some(r => r.reason_code === 'no_knowledge_evidence'));
  assert.ok(logs.some(r => r.result_kind === 'report_record'));
  assert.ok(logs.some(r => r.result_kind === 'knowledge_empty' && r.hit_count === 0));
});
test('failed changed task does not replace the last committed follow-up policy', async () => {
  const { runtime, requests, logs } = setup([call('query_report_status'), msg('已提交'), msg('', { stopReason: 'error' }), call('check_report_deadline'), call('query_report_status'), msg('已提交')]);
  await runtime.ask('PRIVATE_MINE2023年储量年报提交了吗？');
  await assert.rejects(runtime.ask('PRIVATE_MINE2024年储量年报逾期了吗？'));
  await runtime.ask('那2024年的呢？');
  assert.equal(requests.length, 2); assert.equal(logs.at(-1).policy, 'status');
});
test('literal knowledge refusal also recovers current report evidence', async () => {
  const { INSUFFICIENT } = await import('./grounding.mjs');
  const { runtime } = setup([call('check_report_deadline'), msg(INSUFFICIENT)]);
  assert.match(await runtime.ask('PRIVATE_MINE2024年储量年报是否按时提交？'), /已按时提交/);
});
test('E02 blocks guessed year, then accepts an explicit year follow-up', async () => {
  const {runtime, requests, logs} = setup([call('query_report_status'), msg('已提交')]);
  const text = await runtime.ask('PRIVATE_MINE的储量年报交了吗？');
  assert.equal(requests.length, 0);
  assert.match(text, /哪一年度/);
  assert.equal(logs.at(-1).outcome, 'clarification');
  assert.equal(await runtime.ask('2024年'), '已提交');
  assert.equal(requests.length, 1);
});
test('D04 retrieves actual rule and example even when model would answer directly', async () => {
  const {runtime, logs} = setup([msg('无来源推断')]);
  const text = await runtime.ask('资料齐全就表示矿山整体合规吗？');
  assert.match(text, /不代表所有资料/);
  assert.match(text, /已经过期/);
  assert.match(text, /来源：06_/);
  assert.ok(logs.some(r=>r.stage==='retrieval' && r.status==='ok'));
});
test('C03 and A05 hide internal details in the answer and history', async () => {
  const {runtime} = setup([msg('已逾期未提交。评估时间为2026年12月13日，时区为Asia/Shanghai。当前为 Pi 接入验证版，使用虚构演示数据。')]);
  const text = await runtime.ask('fixture');
  assert.match(text,/已逾期未提交/);
  assert.doesNotMatch(text,/评估时间|Asia|接入验证/);
  assert.equal(runtime.agent.state.messages.at(-1).content[0].text,text);
});
test('D04 cannot use unrelated hits, and E04 remains a specific business question', async () => {
  const events = [];
  const {runtime} = setup([msg('无法确认整体合规。')], {
    knowledgeTool: { ...createKnowledgeTool(), execute: async () => ({content:[{type:'text',text:JSON.stringify({matches:[{source:'规则',content:'不相关的材料'}]})}]}) },
  });
  const answer = await runtime.ask('资料齐全就代表矿山整体合规吗？',{onTool:(_,status)=>events.push(status)});
  assert.match(answer,/检索材料不足/);
  assert.deepEqual(events,['running','done']);
  assert.equal(await runtime.ask('甲矿山的证照、年报和其他资料都齐全了吗？能确定它整体合规吗？'),'无法确认整体合规。');
});
test('D04 service failure rolls back and never exposes upstream errors', async () => {
  const {runtime,logs} = setup([], {knowledgeTool:{...createKnowledgeTool(),execute:async()=>{throw Error('PRIVATE_FAILURE');}}});
  const before = runtime.agent.state.messages.slice();
  await assert.rejects(runtime.ask('资料齐全就表示矿山整体合规吗？'),/本次查询未完成/);
  assert.deepEqual(runtime.agent.state.messages,before);
  assert.doesNotMatch(JSON.stringify(logs),/PRIVATE_FAILURE/);
});
test('deadline evidence sent to the model retains business dates only', async () => {
  const {runtime} = setup([call('check_report_deadline'), ctx => {
    const content = JSON.stringify(ctx.messages.find(m=>m.role==='toolResult').content);
    assert.match(content,/2025-03-24/);
    assert.doesNotMatch(content,/evaluated_at|timezone|Asia\/Shanghai/);
    return msg('已按时提交。');
  }]);
  assert.equal(await runtime.ask('PRIVATE_MINE2024年储量年报是否逾期？'),'已按时提交。');
});
