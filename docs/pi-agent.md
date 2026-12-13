# Pi Agent：当前部署版本

适用：`deploy/pi-demo`，2026-12-13 稳定功能提交 `69cb83d`。[稳定基线、评测与回退](releases/stable-2026-12-13.md)。 [当前架构](current-architecture.md)。

基线使用 `deepseek/deepseek-v4.1-flash-1017`。缺年追问和资料齐全性通用规则可直接处理，日志可能没有模型轮次。结合 `policy`、`validation_branch`、`outcome`、`reason_code` 和工具状态判断路径。

使用 Pi Core / Pi AI 1.4.0。对话模型由 OpenRouter 接入，CloudBase 提供业务记录，Dify 提供知识原文检索。演示数据和规则不能外推为现实监管结论。

## 启动与配置

Node.js 22.19+，先执行 `npm ci`。首次复制 `.env.example` 为 `.env`，已有配置不要覆盖。配置 `PI_MODEL_API_KEY`、必填 `PI_MODEL`、CloudBase 地址和凭据，以及 Dify 知识库 API 密钥、地址和数据集 ID。知识库密钥不同于 Workflow 应用密钥。

```sh
npm run agent:web
```

本地 H5 为 http://127.0.0.1:5180/h5，独立 Pi 页面位于 `/`。`PI_WEB_PORT` 控制本地端口。默认 embedded 模式自动启动进程内业务 API，不需另开 `npm start`；使用已有服务时配置 `PI_BUSINESS_MODE=http` 和 `PI_BUSINESS_BASE_URL`。非本机业务地址会直接连接。

Render 使用 `node agent/web.mjs`、平台 `PORT` 和 `0.0.0.0`；必须配置 `DEMO_PASSWORD`，用户名为 `demo`。本地通常监听回环地址，配置口令后同样启用访问保护。口令不构成细粒度用户权限。旧 `npm run preview` 走 Dify Workflow，不是 Pi 服务。

CLI 使用 `npm run agent`，可追加单次问题；交互输入 `/exit` 退出。服务或 CLI 重启会清除内存历史。模型请求将问题、上下文及必要工具结果发送给配置的供应商；凭据留在服务端，勿提交 `.env`。

## 五类工具

| 工具 | 功能 |
| --- | --- |
| query_entity | 企业、矿山、生产线档案或指定属性 |
| query_relations | 企业→矿山/生产线、矿山→企业/生产线、生产线→矿山/企业 |
| query_report_status | 指定对象、年度和报告类型的提交记录 |
| check_report_deadline | 自带记录查询的年报逾期判断，无须先重复查状态 |
| search_knowledge | Dify 原文检索；PI_KNOWLEDGE_MODE=local 使用本地测试知识源 |

工具保持顺序执行，每问最多允许 4 次工具调用尝试、最多 6 轮内部处理、90 秒总超时。业务工具请求与 Dify 请求各有 20 秒限制；业务 API 内部查询预算为 15 秒。未新增并行、结果缓存或自动去重。

## 阶段反馈

服务使用 NDJSON：progress、tool、heartbeat、answer、error。实际模型轮次可显示等待和生成，工具事件显示执行状态，最终答案前显示校验阶段。两端共用 UTF-8 增量解析器，必须收到最终 answer 才算完成。

正文在既有校验完成后完整显示，不是逐 token 输出。校验正常结束可能产生安全拒答，不代表业务答案正确。首次模型 delta 可能是文本、思考或工具调用增量，不等于首次正文显示；不会向前端展示原始思考内容。

## 上下文与历史

- Web 会话闲置 30 分钟过期，最多 20 个会话，全服务最多 2 个活动请求，同一会话不重叠执行。
- Web 和 runtime 默认最多 20 个成功问答，CLI 同样受 runtime 限制。
- 每次模型调用前检查序列化上下文，默认 200000 个 JavaScript UTF-16 字符单元。`PI_MAX_CONTEXT_CHARS` 必须为正安全整数；不是 Token 预算，空字符串和无效值会拒绝配置。
- 失败、超时、中断或超限会恢复本次提问前的成功历史，不静默裁剪、压缩或自动摘要。
- 超限提示新对话或缩小范围；单次工具结果过大时，仅新对话可能仍不够。默认阈值未经真实长会话校准。

## 隐私安全诊断

默认逐行 JSON，event=mining_stage，每次请求使用随机 request_id。记录 request、context、model、first_delta、tool、retrieval、validation 等阶段及耗时、轮数、长度、调用计数和供应商返回的 Token 用量。

日志字段采用白名单，不记录完整问题、历史、系统提示词、工具参数与结果、知识原文、答案、凭据、原始错误或堆栈。日志写入失败不影响回答；日志聚合与保留周期尚未配置。

tool_calls 包括触发上限被拦截的尝试，不等于 HTTP 请求数；duplicate_calls 只计同一请求内工具名与序列化参数完全相同的重复，不是语义去重。检索耗时未拆分 Dify 内部召回和重排，模型阶段也不等于纯推理时间。

## 验证

稳定版 `npm test` 通过 99 项。线上数据见[评测说明](demo-evaluation.md)。

`npm run agent:check` 和 `node agent/check-web.mjs` 为真实联调脚本，需按脚本配置服务，可能产生模型费用；不代替浏览器和完整业务验收。
