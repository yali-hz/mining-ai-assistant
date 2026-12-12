// Conservative task classification: ambiguous/multiple tasks retain existing tools.
export function reportPolicy(question, previous = 'unrestricted') {
  const q = question.replace(/\s/g, '');
  if (/^(?:那|那么)?(?:19|20)\d{2}年(?:的)?(?:呢|怎么样)?[？?。！!]*$/.test(q)) return previous;
  if (!/年报|报告/.test(q)) return 'unrestricted';
  const rule = /通用|规则|要求|材料/.test(q) || (!/(?:19|20)\d{2}年/.test(q) && /报送期限|截止日期|什么时候|何时|最晚/.test(q));
  const deadline = /逾期|按时|超期|补交/.test(q);
  const status = /提交了吗|交了吗|是否.*提交|提交状态|报送状态|有没有.*提交|提交了没有/.test(q);
  if ((rule && (deadline || status)) || /以及|另外|同时|并且|面积|产能|生产线数量/.test(q)) return 'unrestricted';
  if (rule) return 'knowledge';
  if (deadline) return 'deadline';
  if (status) return 'status';
  return 'unrestricted';
}
export function toolAllowed(policy, name) {
  if (policy === 'status') return !['check_report_deadline', 'search_knowledge'].includes(name);
  if (policy === 'deadline') return !['query_report_status', 'search_knowledge'].includes(name);
  if (policy === 'knowledge') return name === 'search_knowledge';
  return true;
}
export const policyGuidance = {
  status: '本轮只查询报告提交状态。使用query_report_status，不追加逾期判断或通用规则检索。',
  deadline: '本轮核对具体报告是否逾期或按时提交。使用check_report_deadline；该工具包含记录查询，不重复调用query_report_status，不追加通用知识检索。',
  knowledge: '本轮查询通用报送规则。使用search_knowledge，不查询具体对象的业务记录。',
  unrestricted: '按用户明确提出的任务调用工具，不自动扩展查询范围。',
};
export function readEvidence(message) {
  if (message.isError) return null;
  try { return JSON.parse(message.content.filter(c => c.type === 'text').map(c => c.text).join('')); } catch { return null; }
}
// Recovery uses current successful tool evidence only; never use the model's JSON as business evidence.
export function recoverReportAnswer(results) {
  const labels = { submitted_on_time: '已按时提交', late_submitted: '已逾期补交', pending: '尚未提交，但未逾期', overdue_not_submitted: '已逾期未提交', unknown: '无法判断是否逾期' };
  const statuses = { submitted: '已提交', late_submitted: '已补交', not_submitted: '登记为未提交', overdue: '登记状态为逾期' };
  const lines = [];
  for (const m of results) {
    if (!['query_report_status', 'check_report_deadline'].includes(m.toolName)) continue;
    const e = readEvidence(m), d = e?.data;
    if (e?.success !== true || typeof e.entity?.name !== 'string' || !d) continue;
    const name = e.entity.name;
    if (d.record_found === false) { lines.push(`${name}${Number.isInteger(d.year) ? '，' + d.year + '年度' : ''}${typeof d.report_type_name === 'string' ? d.report_type_name : ''}：本次未找到报告登记记录，无法判断是否提交或逾期。`); continue; }
    if (d.record_found !== true || !Number.isInteger(d.year) || typeof d.report_type_name !== 'string') continue;
    const verdict = m.toolName === 'check_report_deadline' ? labels[e.assessment?.decision] : statuses[d.status];
    if (!verdict) continue;
    const dates = ['submitted_at', 'due_date'].flatMap(key => typeof d[key] === 'string' && /^\d{4}-\d{2}-\d{2}(?:T[\d:.+Z-]+)?$/.test(d[key]) ? [`${key === 'submitted_at' ? '提交日期' : '截止日期'}：${d[key]}`] : []);
    lines.push(`${name}，${d.year}年度${d.report_type_name}：${verdict}${dates.length ? '；' + dates.join('；') : ''}。${e.assessment?.warning ? '登记标记与日期计算存在差异，需核对。' : ''}`);
  }
  if (!lines.length) return null;
  return '本轮已核实的报告记录如下（仅涵盖下列对象，不代表全量核查）：\n\n' + [...new Set(lines)].join('\n') + '\n\n未列出的对象或其他事项尚未确认。逾期判断采用项目虚拟测试规则；报告提交不代表审批通过或整体合规。';
}
