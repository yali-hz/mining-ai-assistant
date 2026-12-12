const labels = Object.freeze({
  model_wait: '正在等待模型响应…',
  model_generating: '模型正在生成，完成核验后展示答案…',
  validating: '正在核验回答与引用…',
});

export function progressLabel(stage) { return labels[stage] || ''; }

// Shared by both frontends. TextDecoder preserves UTF-8 across network chunks.
export async function consumeNDJSON(body, consume) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const line = value => { if (value.trim()) consume(JSON.parse(value)); };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n'); buffer = lines.pop();
      lines.forEach(line);
    }
    buffer += decoder.decode(); line(buffer);
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
