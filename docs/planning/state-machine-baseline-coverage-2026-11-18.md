# 状态机基线、实施进度与覆盖清单

> 核对日期：2026-11-18。用于负责人重新规划项目，不启动或恢复任何实施。
> 当前 checkout：`docs/business-first-workbench-delivery`，HEAD `a34b0cc1`。
> V2 实现：`.claude/worktrees/unified-lifecycle-v2`，分支 `worktree-unified-lifecycle-v2`，HEAD `960813db`。
> 本次只读代码/文档并运行定向非数据库测试；没有合并、迁移数据库、启动生产流程或修改另一 worktree。

## 1. 核心结论

**状态机是项目开发的核心基线；样本用于验证它，不反过来决定开发能否继续。**

当前必须分清三个概念：

1. **当前 checkout 的 V1 实现**：14 个生命周期节点、32 个规范事件，存在货柜粗状态、流程状态、节点状态和任务/工单状态等不同轨道。
2. **独立分支的 V2 实现**：30 节点（27 编号业务节点 + 3 管理节点）、35 个事件、scope 模型、显式边、内部事件应用与持久化已写入代码并提交；不是只有设计。
3. **业务全链切换进度**：V2 尚未合入当前 checkout；现有业务动作/工作台没有全面接入 V2。目录完整和核心测试通过，不等于全部岗位动作已经驱动 V2。

此前项目盘点把 V2 归为“未授权实验、仅待设计”不准确，应撤回这一判断。V2 worktree 的正式契约记录其按已批准设计实施；保留/终止应依据这套实际实现与剩余缺口决定，不能只看根目录未跟踪 spec/plan。

本机引用状态：本地 `main` 为 `1357e184`，`origin/main` 缓存引用为 `4976e622`（已包含 PR #201 海运整合）。本次未联网刷新，不把缓存远端引用说成远端实时状态。V2 HEAD 不在当前 HEAD 或本地 main 的祖先链中。

## 2. 哪些状态不能混成一条

| 轨道              | 当前定义/作用                                                                                                       | 不代表什么                                               |
| ----------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| 生命周期节点位置  | V1 14 节点；V2 30 节点目录与 scope 内主位置                                                                         | 不替代岗位是否已领取、文件齐套或费用结清                 |
| FlowInstance 状态 | V1：draft / active / completed / cancelled；V2 契约：active / completed / cancelled                                 | 枚举存在不证明取消/结案动作均已实现                      |
| NodeInstance 状态 | V1：pending / active / blocked / completed / skipped / cancelled；V2：pending / active / completed / not_applicable | 节点定义不等于完成；当前主位置与各并行实例分别表达       |
| 货柜粗状态        | not_shipped / shipped / in_transit / at_port / picked_up / unloaded / returned_empty / cancelled                    | 是粗投影，不能替代完整节点图                             |
| NodeTask 状态     | pending / in_progress / blocked / completed / reopened / cancelled                                                  | 完成任务不证明运输事实发生                               |
| WorkOrder 状态    | draft / ready / in_progress / blocked / completed / failed / reopened / cancelled                                   | 工单执行结果不等于海关放行或下游接收                     |
| 事实与时间状态    | planned / estimated / actual，来源/核验/有效版本，应用接受或拒绝                                                    | ETA 到期、接口接收、候选存在都不自动完成节点             |
| 异常与管理轨      | Hold、短少破损、结算、复盘、归档                                                                                    | 不应篡改物理位置，也不要求还箱后等财务结案才显示运输完成 |

项目还存在选品、NPI、寻源、导入、证据等专业状态。这些属于各领域状态机，不应并入运输 30 节点。本报告重点核对生命周期、任务/工单及相关事实/异常规则，不声称已穷尽全项目所有专业聚合的转换覆盖率。

## 3. V1：当前 checkout 已有基线

### 3.1 14 节点与完成事件

| 顺序 | 节点                           | 主要可完成事件                |
| ---- | ------------------------------ | ----------------------------- |
| 1    | cargo_ready 备货               | cargo_ready                   |
| 2    | container_stuffing 装箱        | stuffed                       |
| 3    | shipment_dispatch 出运装载     | loaded                        |
| 4    | origin_departure 离港          | departed                      |
| 5    | ocean_transit 海运             | transit_arrived / arrived     |
| 6    | transshipment 中转             | transit_departed              |
| 7    | customs_clearance 清关         | container_customs_completed   |
| 8    | destination_arrival 目的港到港 | arrived                       |
| 9    | rail_transfer 海铁             | rail_handover                 |
| 10   | container_pickup 提柜          | gate_out                      |
| 11   | warehouse_delivery 送仓        | delivered / warehouse_arrival |
| 12   | container_unloading 卸货清点   | unloaded                      |
| 13   | container_unstuffing 卸空      | unstuffed                     |
| 14   | empty_return 还箱              | returned_empty                |

14/14 节点有目录和事件映射。注意：这是结构覆盖，不是 14/14 业务全链端到端验证。

### 3.2 已实现规则

- 目标节点存在、适用；明确不适用节点不能应用。
- 目标被 block 时等待，不强行完成；已完成历史密封，普通事件不能覆盖。
- 按 `NODE_SEQUENCE` 检查全部前序，未完成则返回 `LIFECYCLE_EVENT_PENDING_PREDECESSOR`。
- 前序实际时间晚于当前事件时拒绝，防止时间倒序。
- 事实身份、tenant/container、event、actual 资格及证据由应用入口检查。
- 装箱、出运、清关、码头可提、送仓、卸货及到港航段等有专项 guard。
- 工单结果策略为 `none`：普通完成工单不直接生成运输 canonical event。
- Block/Resolve、适用性、日期事实重放、Inbox/Outbox 等有独立规则与测试。

关键实现：

- `packages/contracts/catalogs/v1/lifecycle-nodes.json`
- `packages/contracts/catalogs/v1/canonical-events.json`
- `apps/api/src/modules/lifecycle-control/domain/node-status.ts`
- `apps/api/src/modules/lifecycle-control/domain/node-event-application.ts`
- `apps/api/src/modules/lifecycle-control/domain/node-specialized-guard.ts`
- `apps/api/src/modules/lifecycle-control/application/apply-lifecycle-event.service.ts`

### 3.3 V1 局限

V1 运行器仍以数字前序为主要规则，不能靠追加几个枚举就自然变为含并行、跨对象、逆向和管理轨的图。清关可在到港前准备、运输完成与管理结案分离等需求，不能简单等同于“按节点编号全部完成”。这些是 V2 必须解决的结构问题，不是样本缺口。

取消、实际事实撤销后的受控纠偏、全流程封存/重开等在 V1 权威中有要求；本次未逐项重新验证其全部可执行入口，不能因 Schema 有命令即计为已交付。

## 4. V2：30 节点详情

下表全部有目录与事件映射；“已定义”不等于该专业模块已产生事件、页面可办理。

| 码                    | 业务结果        | 轨道                              | 当前事件映射                                        |
| --------------------- | --------------- | --------------------------------- | --------------------------------------------------- |
| s0                    | 需求确认        | 主流程                            | demand_confirmed                                    |
| s0a                   | 备货完成        | 主流程                            | cargo_ready                                         |
| s1                    | 订舱配载        | 主流程                            | booking_confirmed                                   |
| s1a                   | 提单确认        | 并行                              | bill_of_lading_confirmed                            |
| s1b                   | 提箱            | 并行                              | empty_picked_up                                     |
| s2a                   | 拖车到场        | 并行                              | truck_arrived                                       |
| s2                    | 装柜封柜        | 主流程                            | stuffed                                             |
| s3                    | 报关出口        | 主流程                            | export_customs_declared                             |
| s4                    | 放行待开船      | 主流程                            | export_released                                     |
| s5                    | 海运在途        | 主流程                            | departed / sailing                                  |
| s5a                   | 中转运输        | 可选运输路径                      | transit_departed                                    |
| s5b                   | 海铁交接        | 可选运输路径                      | rail_handover                                       |
| s6                    | 到港            | 主流程                            | arrived                                             |
| s7                    | 清关申报        | 主流程                            | customs_filed                                       |
| s7a                   | 查验 / Hold     | 正交异常                          | hold / inspection / hold_released                   |
| s8                    | 联合可提结果    | 主流程                            | pickup_readiness_confirmed                          |
| s9                    | 提柜 / 港后运输 | 主流程                            | gate_out                                            |
| s10                   | 送仓签收        | 主流程                            | delivered / warehouse_arrival                       |
| s10a                  | 卸货清点        | 主流程                            | unloaded                                            |
| s10b                  | 短少破损确认    | 正交异常                          | shortage_damage_recorded / shortage_damage_resolved |
| s10c                  | 柜内卸空确认    | 主流程                            | unstuffed                                           |
| s11                   | 上架分池        | 主流程                            | putaway_completed                                   |
| s11a                  | 库存流转        | 适用路径                          | inventory_moved                                     |
| s12                   | 尾程出库        | 主流程                            | outbound_dispatched                                 |
| s13                   | 妥投            | 主流程                            | delivery_confirmed                                  |
| s13a                  | 退货处理        | 独立逆向实例（实现标为 parallel） | return_processed                                    |
| s9a                   | 还箱            | 运输收尾                          | returned_empty                                      |
| SETTLEMENT_COST_RECON | 费用结算        | 管理轨                            | cost_reconciled                                     |
| REVIEW_EXCEPTION      | 异常复盘        | 管理轨                            | exception_review_completed                          |
| ARCHIVE_CLOSURE       | 归档            | 管理轨                            | lifecycle_archived                                  |

目录统计：30 节点，35 事件；track 分组为 transport 21、parallel 4、exception 2、management 3。目录列有 34 条 nextNodeCodes 边、9 个 activationFrom 引用、2 条 scopeNextEdges。三组数字存在语义重叠，不相加为“45 条唯一状态边”。

### 4.1 图的关键语义

- 基础路线：需求 → 备货 → 订舱 → 装柜 → 出口报关 → 放行待开船 → 海运 → 到港 → 清关 → 联合可提 → 提柜 → 送仓 → 卸货 → 卸空。
- 不是每个对象机械走完全部 30 节点。Shipment、Container、备货单、货物、库存按 scope 拥有不同节点；跨 scope 消费完成事实引用，不复制别的对象事实。
- s1a/s1b/s2a 可独立完成；s2 检查 cargoLoaded/sealRecorded 必须为布尔 true，不接受字符串 truthy。
- s5a/s5b 需路径适用事实，支持回 s5 或继续到港。
- s7a/s10b 激活/解除不替换主 `currentNodeCode`；Hold 可限制联合可提，短少处理不能被误报为主流程跳转。
- s8 要求 customsReleased、carrierReleased、terminalAvailable、feesCleared、holdsCleared。
- s10c 后允许独立还箱，不能强迫货柜等待商品妥投；s9a 需 emptyReturnReceiptVerified。
- 运输完成后 `transportCompleted=true`，主位置保留 s9a；结算、复盘、归档作为实例管理，不覆盖运输主位置。
- 发生过异常，即使已解除，归档仍要求复盘；活动异常也不能被“无需复盘”绕过。

### 4.2 代码已实施层

- V2 JSON Schema、生成类型和漂移门禁。
- 显式转换器 `canTransitionV2`、scope 内运行器 `applyV2Event`。
- `LifecycleV2Service.initialize/get/apply` 内部应用入口，无新 V2 HTTP 流转入口。
- 复用 FlowInstance/NodeInstance/CanonicalEvent；scope、版本、运输完成投影、应用审计和尝试审计。
- scope 锁、expectedVersion、领域来源匹配、幂等回放、拒绝不改状态、同事务节点/flow/审计写入。
- 规则求值 PASS/WARN/BLOCK/UNKNOWN，规则版本/hash/guard 快照。
- V1 查询按 definitionVersion 隔离，防止把 V2 值强制转换为旧类型。

相关提交（均在 V2 分支）：`391ef141`、`5a7af8b1`、`36ebda32`、`d55e1254`、`be17272c`、`1f37deb8`。后续 `0edf6395` 四维投影、`728bf30c` 海运交办/回执恢复、`960813db` 国家候选配置不等于全链已消费 V2。

## 5. 进度与覆盖度：按不同分母报告

| 层级                          | 当前覆盖/进度                                                                            | 不能扩大成的结论                                                    |
| ----------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| V1 节点目录                   | 14/14 有定义和可完成事件映射                                                             | 不是全部岗位路径已经端到端覆盖                                      |
| V2 节点目录                   | 30/30，包括 27 编号 + 3 管理                                                             | 只说明结构齐备                                                      |
| V2 节点到事件映射             | 30/30 节点至少一个事件，共 35 个事件                                                     | 不证明 35 个事件均已有专业生产者                                    |
| V2 显式图                     | 34 next 引用、9 activation 引用、2 scope 边已入目录/运行规则                             | 未建立每条唯一边的“正常 + 拒绝 + 恢复”完整对账矩阵                  |
| V2 转换单测                   | 7 个用例，含 17 段主路径循环、并行、可选、回主路径及管理约束                             | 不等于所有 scope × 边 × 条件组合覆盖                                |
| V2 运行器单测                 | 9 个用例，含无历史补齐、前序、并行、异常、归档及跨对象                                   | 不等于实际业务 API/页面全链切换                                     |
| V2 核心/规则回放（本次运行）  | 8 文件 / 32 项通过                                                                       | 没运行整仓测试，不是代码行/分支覆盖率                               |
| V1 定向检查（本次运行）       | 34 文件 / 236 项通过，含生命周期 domain、事件应用、block/resolve、任务聚合/outcome       | 包含消息/可靠性等关联测试，不能全部当作 236 条状态边测试            |
| 样本转换/覆盖脚本（本次运行） | 17 项通过，验证坏输入、缺口、冲突、确定性、无副作用 dry-run                              | 不是旧样本已应用成 V2 运行实例                                      |
| V2 契约门禁（本次运行）       | 30 schema、30 V2 节点/35 V2 事件；生成类型无漂移                                         | 不代表迁移已部署或业务接入完成                                      |
| V2 数据库专项                 | 存在 13 个集成用例；brief 记录专用隔离库曾 13 项通过                                     | 本次未重跑数据库用例，不以历史记录替代本次执行；测试库也不是生产库  |
| scope 承载                    | container / shipment 有运行与跨 scope 集成用例；replenishment_order / cargo 有初始化承载 | cargo/备货单完整链未证明；inventory 无实体入口，初始化明确拒绝      |
| 专业调用接入                  | 检索 `LifecycleV2Service` 的调用只找到模块/导出与集成测试                                | 尚未找到专业生产用例调用 V2 的完整链；不能宣称现有业务已全面驱动 V2 |
| 页面消费                      | 分支有四维账、海运责任交办和清关候选配置首片                                             | 四维柜态仍沿用既有 Container 投影，不是 30 节点办理全覆盖           |
| 分支整合                      | V2 已提交在独立 worktree；尚未整合进当前 checkout                                        | 不能把当前页面等同于 V2 分支页面                                    |

**不提供“项目状态机已完成 XX%”的混合数字。** 目录是 30/30，业务接入与测试路径仍有未覆盖项；把它们平均成一个百分比会掩盖真正缺口。本次未运行 instrumentation coverage，因此不报语句/分支覆盖率。

## 6. 已有测试具体证明什么

V2 数据库 13 项用例源码覆盖：scope 初始化及 V1 隔离、并行完成、同键异载荷与版本冲突、错误 scope/预计事件拒绝、真实规则 UNKNOWN、并发竞争、同事件换投递键不重复应用、撤销来源拒绝、运输/异常/管理路径、拒绝尝试审计、精确交接事实、Shipment→关联柜跨 scope、nullable container 的 Shipment 流。

这些测试直接构造开发事实与回执。它们的价值在于证明“按规则通过或按预期拒绝”，不是证明事件真实发生。8 份旧样本转换成 pending/unknown 不是开发失败；应核对反馈是否预期，并用完整构造样本测试成功路径。

规则样本覆盖包另有 13 法域/91 维、14 场景、25 四维表行的结构/回放测试。这是输入与规则反馈覆盖，**不是 30 节点全链接入覆盖，也不是 14 场景已经能从原岗位完成全部处置恢复。**

## 7. 剩余缺口（代码/行为，不是数据真实性）

1. **V2 内核与专业动作未全面衔接。** 需列每个事件的生产用例、接收入口、scope、转换结果、下一动作及页面消费，不能只列事件名。
2. **V1→V2 未完成单一路径切换。** 目前版本隔离防误读已做，但旧消费者继续执行 V1；需要明确切换/兼容边界，不能长期把两套运行器都当当前权威。
3. **节点、边、guard、scope 的覆盖矩阵不完整。** 缺少逐条允许/禁止/等待/重试/重复/乱序/纠偏映射，不能从测试数量推导 100%。
4. **专业来源端口有限。** V2 持久化入口当前明确验证 lifecycle_date_fact（container）和 shipment_handoff（shipment）；其它专业结果如何受控成为事件，须逐节点接线并测试。
5. **待应用、纠偏、重复进入的生命周期仍需专项核对。** 当前 V2 对已拒绝事件换 key 返回 EVENT_PREVIOUSLY_REJECTED；因此缺前置事件在条件补齐后如何恢复，需要明确重评/新事件策略。路由回主路径、再次 Hold、重复里程碑、历史事实撤销/更正不能只靠正向用例推定正确。本条是待核覆盖项，不在本报告直接裁为已复现 bug。
6. **通用 Block/Resolve 与 V2 节点状态的衔接未证明。** V1 block 以粗 nodeCode 与 currentNodeCode 匹配；V2 主位置存 systemEnum，节点实例存业务码且 V2 NodeState 无 blocked。不能仅因两套代码同时存在就认为可直接复用，须明确协议和测试。
7. **取消、封存/重开、管理结案状态未完整验证。** V2 内部公开方法为 initialize/get/apply；数据库 accepted 路径更新 currentNodeCode/version/transportCompleted，未在该路径同步 FlowInstance.state 的 completed/cancelled。归档实例完成与流程结案的最终语义需独立核实。
8. **inventory 等节点目录先于实体/专业流程。** s11a、s13a 等有目录/事件，不等于对应库存和逆向岗位入口已实现。
9. **最终整合验证尚未证明。** 未在本次执行完整数据库迁移、全量测试、浏览器全链和最终整合门禁；这是验证范围记录，不是要求先取得完整真实生产数据。

## 8. 当前规划处置建议（不自动开工）

- 将“统一状态机基线”与海运、规则配置、清关 UI、14 场景业务处置等消费者进度分开报告；保留同一业务依赖，不以消费者越做越多冒充内核已切换。
- 保留 V2 已有提交与测试成果，不能按此前错误盘点直接删除或认定无实施。
- 若负责人重建 brief，先固定一个可验证结果：**选定现有业务动作，通过 V2 受控转换并由既有页面读回；正常、错误/缺失、重复、并发和条件补齐恢复均符合预期。** 本报告不擅自挑选或启动该动作。
- 所有测试可用构造样本；样本真实性、完整性和生产实绩不是当前开发阻塞。
- 另一 worktree 当前有 7C 异常办理未提交改动；本次没有修改、清理或终止它，后续由负责人裁决。

## 9. 本次检查记录

- 当前 checkout 定向 Vitest：34 文件、236 项通过。
- V2 worktree 定向 Vitest：8 文件、32 项通过。
- V2 sample-conversion/business-rule-coverage Node tests：17 项通过。
- `scripts/validate-contract-schemas.mjs`：通过，30 schema / 30 V2 节点 / 35 V2 事件，保留 14 V1 节点 / 32 事件。
- `scripts/generate-contracts.mjs --check`：通过。
- V2 核心 lifecycle-control 与 contracts 路径无未提交差异；其它路径有在途改动，结果不视为冻结发布候选。
- 本次未跑数据库 integration、未算行/分支 coverage、未跑全量 validate、未浏览器验收、未 fetch/确认最新远端 CI。
