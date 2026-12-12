# CloudBase 数据说明

当前业务链路通过 CloudBase PostgreSQL PostgREST 只读查询；本页不是建表或迁移脚本。

## 仓库虚拟数据快照

| 表 | CSV 记录数 |
| --- | ---: |
| enterprise | 3 |
| mine | 6 |
| production_line | 13 |
| report | 172 |
| report_upload_record | 135 |

数量来自冻结项目文件，不代表已核验的实时 CloudBase 行数。线上问答读取远端数据库，更新数据后需重新盘点。

## 关联和边界

- 企业、矿山、生产线通过登记外键关联，支持六个查询方向，见[业务 API](business-query.md)。
- report 是资料定义，不是上传证据；report_upload_record 是提交记录，不能把定义数量当成提交数量。
- 当前报告工具直接按 object_type、object_id、year、report_type_name 查询上传记录，不依赖 report 表，不能确认所有应交项、启用状态或全量齐全性。
- 无记录不等于未提交；已提交不等于审核通过。没有完整审批结果或整体合规判断能力。
- 企业归属使用已实现的外键关系，不能混用父级企业、经营主体和矿权主体。

配置 CLOUDBASE_BASE_URL 和 CLOUDBASE_TOKEN，凭据只留在服务端。历史联调使用只读权限；本次未重新审计线上 RLS，接口只发 GET 不等于完整租户隔离。此次不修改表、CSV、权限和规则，线上数据与参考版本仍需单独核对。
