import { groundKnowledgeAnswer, INSUFFICIENT } from './grounding.mjs';

export function needsYear(question, policy, previousQuestion) {
  if (!['status', 'deadline'].includes(policy)) return false;
  const q = question.replace(/\s/g, '');
  if (!/储量年报|卤水监测年报|年度开发利用报告|国情调查报告/.test(q)) return false;
  if (/(?:19|20)\d{2}|2100|[二〇零一三四五六七八九]{4}年|今年|去年|前年|上年度|本年度/.test(q)) return false;
  if (previousQuestion && /^(?:那|同年|该年度|这座|它)/.test(q) && /(?:19|20)\d{2}/.test(previousQuestion)) return false;
  return true;
}

export function isCompletenessRule(question) {
  return /^(?:请问[,，]?)?(?:矿山的?)?(?:资料|材料)(?:都|全部)?(?:齐全|完整)(?:了)?(?:是否|是不是|就|能|可以|就能|就可以|是否就)?(?:表示|代表|等于|等同于|意味着|说明|证明|认定)(?:该)?(?:矿山)?(?:整体|完全)?合规(?:了)?(?:吗|么)?[?？。]*$/.test(question.replace(/\s/g, ''));
}

// Only render sentences that are actually present in the configured retrieval result.
export function completenessAnswer(matches) {
  const rule = '资料齐全只表示资料是否存在并满足完整性要求，不代表所有资料均处于有效或合规状态。';
  const example = '例如，采矿权证书已经上传但已经过期时，资料可以视为存在，但证照合规状态仍为异常。';
  const docs = matches.filter(d => typeof d?.content === 'string' && typeof d.source === 'string' && d.source.trim());
  const source = docs.find(d => d.content.includes(rule));
  if (!source) return INSUFFICIENT;
  const quotes = [{ source: source.source, text: rule }];
  if (docs.some(d => d.source === source.source && d.content.includes(example))) {
    quotes.push({ source: source.source, text: example });
  }
  const text = groundKnowledgeAnswer(JSON.stringify({ status: 'supported', quotes }), [{ matches: docs }]);
  return text === INSUFFICIENT ? text : '不能仅凭资料齐全认定矿山整体合规。\n\n' + text;
}

export function publicAnswer(text) {
  return text
    .replace(/(?:当前为|当前是|本系统为)?\s*Pi\s*接入验证版[，,、]?/gi, '')
    .replace(/[，,；;]?\s*(?:[-*•]\s*)?\**(?:评估时间|判定时间|计算时区|评估时区|时区|evaluated_at|timezone)\**\s*(?:为|是|[:：=])\s*[^。；;，,\n]*/gi, '')
    .replace(/Asia\/Shanghai/g, '')
    .replace(/。{2,}/g, '。').replace(/（\s*）/g, '').trim();
}

export function directExchange(question, text, model) {
  const timestamp = Date.now();
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };
  return [
    { role: 'user', content: [{ type: 'text', text: question }], timestamp },
    { role: 'assistant', content: [{ type: 'text', text }], timestamp, model: model.id,
      api: model.api, provider: model.provider, stopReason: 'stop', usage: { ...usage, cost: { ...usage, total: 0 } } },
  ];
}
