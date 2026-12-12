import { consumeNDJSON, progressLabel } from './stream.mjs';

export async function sendMessage({ question, onProgress = () => {} }) {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question }),
    signal: AbortSignal.timeout(125_000),
  });
  if (response.ok && response.headers.get('content-type')?.includes('application/x-ndjson')) {
    let answer;
    await consumeNDJSON(response.body, event => {
      if (event.type === 'error') throw Error(event.error);
      if (event.type === 'progress' && progressLabel(event.stage)) onProgress(progressLabel(event.stage));
      if (event.type === 'tool') onProgress(`${event.status === 'running' ? '进行中' : event.status === 'done' ? '已完成' : '未成功'} · ${event.label}`);
      if (event.type === 'answer') answer = event.text;
    });
    if (!answer) throw Error('连接中断，未收到完整回答，请重试。');
    return { text: answer };
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || '查询暂时失败，请重新发送问题。');
  return result;
}
