> **历史 Dify Workflow 记录，非当前 Pi 主链路说明。** 下文节点、检索参数及验证状态仅适用于对应历史工作流，不证明当前线上配置或质量。请阅读[当前架构](current-architecture.md)和 [Pi 检索配置](dify-retrieval-config.md)。

---

# 主 Workflow v1

- 当前主 Workflow 包含 4 个分类分支：`policy_query`、`material_query`、`business_status_query`、`compliance_judgement`。
- 4 条核心 Eval 已能正确路由（根据用户在 Dify 中的测试结果）。
- 当前分支输出仍存在幻觉，尚未接入 RAG / Tool / Rule。
- 下一步接入 RAG，为政策 / 材料问答提供知识依据，解决 grounding 问题。
