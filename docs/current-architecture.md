# 当前 Pi 架构与文档索引

适用：`deploy/pi-demo`，2026-12-13 稳定功能提交 `69cb83d`。[稳定基线、评测与回退](releases/stable-2026-12-13.md)。

服务端在模型调用前检查已识别的报告缺年问题，必要时直接追问。对资料齐全与整体合规关系的通用问法，直接检索和核验知识原文。其他请求进入下方 Agent 流程。

```text
H5（app/templates + app/static）
 → Node.js / Express（agent/web.mjs，访问口令、内存会话）
 → Pi Agent（OpenRouter，PI_MODEL 指定对话模型）
     ├─ 基础信息 / 关系 / 年报状态 → 业务 API → CloudBase PostgREST
     ├─ 年报逾期工具 → 查询记录 → 程序判断
     └─ 知识检索 → Dify Dataset Retrieve API → 原文证据
 → 既有回答校验 → 完整答案
```

默认 embedded 模式在同一进程启动仅监听本机的业务 API，也支持已有业务服务。Dify 在当前链路负责知识检索，不运行旧 Workflow 编排。

## 能力与边界

- 企业、矿山、生产线基础信息和六个方向的关联查询。
- 指定对象、年度、报告类型的提交状态及逾期判断；无记录不等于未提交，提交不等于审批通过。
- 知识检索与既有引用校验；命中不保证能回答，混合回答也不保证全面事实核验。
- 进程内多轮问答、真实阶段进度、脱敏计时和上下文保护；最终正文完整显示。
- Pi 尚未接入采矿证风险计算工具、全量材料齐全检查和整体风险评级；没有自动摘要、持久聊天历史或完整租户权限体系。演示口令不等于细粒度权限。

业务数据及知识材料包含虚拟演示内容，不能作为现实监管结论。线上读取 CloudBase 和已配置 Dify 知识库；仓库 CSV 和源文档不证明线上副本相同。

## 文档索引

| 文档 | 范围 |
| --- | --- |
| [Pi 使用说明](pi-agent.md) | 当前工具、启动、诊断与限制 |
| [业务 API](business-query.md) | 当前只读接口契约 |
| [Dify 检索](dify-retrieval-config.md) | 当前 Pi 显式检索参数 |
| [数据说明](cloudbase-setup.md) | 仓库快照及关联边界 |
| [发布与回退](releases/phase1-2026-12-12.md) | 第一阶段已验证事实和回退点 |
| [评测说明](demo-evaluation.md) | 当前复测状态、历史通用模板 |
| [旧架构](architecture.md)、[数据库规划](../database/README.md) | 历史 Flask / SQLite 方案 |
| [旧 H5 代理](../app/README.md) | 旧 Workflow 兼容入口，静态资源仍与 Pi 共用 |
| [知识 Workflow](knowledge-query.md)、[路由评测](knowledge-query-eval.md)、[Workflow A](workflow-a.md)、[Workflow B](workflow-b.md) | 历史 Dify 设计及验证 |
| [早期 REST 联调](cloudbase-api.md)、[Mock API](../mock-api/README.md) | 独立历史测试，不替代当前契约 |

知识规则原文位于 `knowledge-base/sources/`；本次只同步维护说明，不改规则正文和数据。
