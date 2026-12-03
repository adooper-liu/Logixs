# V2 生命周期内核重写设计

**日期：** 2026-11-23  
**状态：** 待负责人批准  
**范围：** 重写生命周期核心，不重写整个项目

## 1. 意图与为什么现在做

当前项目已经形成 V2 30 节点目录、scope、显式状态边、规则、审计和部分真实业务薄片，但 V1 运行面、旧消费者和 V2 内部能力仍然交织。继续在混合现场逐项修补，会不断暴露新的契约、投影和兼容边界，无法稳定进入正式业务开发。

本设计把生命周期核心重新收敛成一个独立、可验证的 V2 内核，同时复用已经稳定的外围能力。目标不是重写整个 Logixs，而是让后续业务开发只有一个状态机入口。

## 2. 目标

1. 建立一个独立的 V2 生命周期内核。
2. V2 是唯一生命周期状态机、唯一当前节点和唯一新业务入口。
3. 新 flow、event、fact、projection、audit 和 action 全部使用 V2。
4. V1 不再参与运行时写入、读取、转换或 fallback。
5. 用一条真实业务薄片证明内核不是纯抽象代码。
6. 内核边界明确后，再按业务薄片继续正式开发。

## 3. 非目标

本次不做：

- 全仓库重写；
- Identity、Evidence、Shipment/Container、Work handoff、Rule management、Prisma/PostgreSQL 或 Web workbench shell 重写；
- 全量 14 个异常场景自动识别；
- 全量 30 节点业务消费者；
- 完整成本指标和多国生产法规发布；
- 生产数据删除、生产数据迁移或生产部署；
- 历史 V1 数据、历史审计和原始历史文档删除；
- 新权限平台或新微服务；
- 通用 30 状态展示看板。

## 4. 设计原则

### 4.1 一个状态机

- 一个 V2 节点目录：27 个编号节点 + 3 个管理终止节点，共 30 个；
- 一个 `currentNodeCode`；
- 一张显式状态图；
- `nodeCode` 与 `systemEnum` 一一映射；
- sequence 只用于展示排序，不用于运行时推导下一状态；
- 不新增 `detailedNodeCode`、第二个当前状态或 V1 平行状态机。

### 4.2 一个可信事实入口

任何 V2 状态推进必须同时具备：

- 租户和 typed scope；
- 已接受的 CanonicalEvent；
- 明确 eventCode/domain/node target；
- actual 时间、confirmed confidence、effective validity；
- domainFactId；
- authority policy；
- source system/reference；
- evidenceRefs；
- `data.facts`；
- 领域规则结果；
- expectedVersion 与幂等键。

V2 内核不接受调用者直接提交 `PASS`、自由文本事实或旧 V1 节点值来推进状态。

### 4.3 事实来源精确绑定

Container 事实应用时必须精确匹配 CanonicalEvent：

- tenant；
- scope/container；
- eventCode；
- domain/sourceSystem；
- authoritySystem；
- occurredAt；
- verified/confirmed/effective/current；
- evidenceRefs。

Shipment handoff 事实继续使用 typed lifecycleFacts，并精确匹配 eventCode、nodeCode、sourceDomain、时间、证据和 facts。

### 4.4 管理轨独立

运输完成在可靠 `s9a` 事实后成立；结算、异常复盘和归档不覆盖运输主节点。

- `SETTLEMENT_COST_RECON` 必须有可核对账单事实、金额、币种和对账引用；
- `REVIEW_EXCEPTION` 必须在发生异常历史时完成；
- `ARCHIVE_CLOSURE` 不能仅凭顺序或按钮完成；
- 未知、缺失或冲突事实必须返回 UNKNOWN/缺口或稳定拒绝。

## 5. 新内核边界

### 5.1 目录结构

```text
apps/api/src/modules/lifecycle-kernel/
  domain/
    lifecycle-catalog.ts
    lifecycle-scope.ts
    lifecycle-event.ts
    lifecycle-fact.ts
    lifecycle-transition.ts
    lifecycle-decision.ts
    lifecycle-audit.ts
  application/
    initialize-lifecycle.service.ts
    apply-lifecycle-event.service.ts
    get-lifecycle-projection.service.ts
  infrastructure/
    prisma-lifecycle-kernel.repository.ts
  presentation/
    lifecycle-kernel.controller.ts
```

这是目标边界。实现时可以沿用仓库当前 `lifecycle-control` 的文件组织，只要最终依赖方向和公开入口等价：

```text
UI / Transport -> Application -> Domain <- Infrastructure
```

Domain 不依赖 Prisma、Nest 或 Web。

### 5.2 契约

继续使用 V2 权威目录和 schema：

```text
packages/contracts/catalogs/v2/lifecycle-nodes.json
packages/contracts/catalogs/v2/canonical-events.json
packages/contracts/schemas/v2/
packages/contracts/generated/contracts-v2.d.ts
```

如现有 V2 schema 与应用边界不一致，以本设计要求的运行时输入为准修正 schema，并增加 schema→application compatibility test。

### 5.3 数据模型

优先复用当前已经存在且与 V2 对应的物理模型：

- `FlowInstance`；
- `NodeInstance`；
- `CanonicalEvent`；
- `LifecycleDateFact`；
- `LifecycleV2Application`；
- `LifecycleV2Attempt`。

新内核不建立第二套生命周期表。只有当前 Schema 无法表达 V2 可信事实或审计不变量时，才追加最小迁移。

所有新运行实例必须满足：

```text
definitionVersion = 2
scopeType + scopeId
currentNodeCode = V2 systemEnum
```

### 5.4 应用接口

目标接口：

```ts
initialize(scope: {
  tenantId: string;
  scopeType: LifecycleScopeTypeV2;
  scopeId: string;
  actorId: string;
}): Promise<FlowV2>;

apply(command: {
  tenantId: string;
  scopeType: LifecycleScopeTypeV2;
  scopeId: string;
  eventId: string;
  expectedVersion: number;
  idempotencyKey: string;
  actorId: string;
  traceId: string;
  ruleSetCode?: string;
}): Promise<ApplicationReceiptV2>;

get(scope: {
  tenantId: string;
  scopeType: LifecycleScopeTypeV2;
  scopeId: string;
}): Promise<LifecycleProjectionV2>;
```

`apply` 只消费已经落库且已接受的 CanonicalEvent；事件本体不由调用者绕过事实层直接注入。

返回投影至少包括：

- 主 `currentNodeCode`；
- 并行节点实例；
- 正交异常实例；
- 管理轨状态；
- transportCompleted；
- 最近回执；
- 缺口、拒绝原因、规则快照和恢复入口。

### 5.5 并发、幂等和审计

状态、节点实例和追加审计在同一事务中处理：

- scope advisory lock；
- expectedVersion；
- tenant + idempotencyKey；
- 同事件/同载荷重放返回首次结果；
- 同键不同载荷稳定冲突；
- 版本冲突写入 attempt audit；
- 拒绝不更新主状态，但保留拒绝审计；
- 审计保存 before/after、event、fact、evidence、rule 和 guard 快照。

## 6. V1 退出边界

V1 不再：

- 提供 lifecycle HTTP 写入口；
- 提供 lifecycle HTTP 读入口；
- 参与新业务 Flow 初始化；
- 参与新事件应用；
- 被 Container operational view 或任务消费者读取；
- 通过转换器生成 V2 完成状态；
- 作为 V2 失败时的 fallback。

历史 V1 数据、审计、迁移和 fixture 不删除，但只作为不可变历史档案。运行时不得消费它们；不做自动历史转换，不凭旧节点猜测 V2 完成。

## 7. 第一条真实业务薄片

负责人已确认采用方案 A：第一条薄片使用 **`cargo` scope**，不把 `cargo_ready` 重新定义为 Container 节点，也不修改 30 节点目录以迁就旧 Container 入口。

第一条内核消费者采用：

```text
cargo scope
→ V2 flow initialize
→ cargo_ready fact
→ V2 canonical event apply
→ V2 projection
→ Cargo Ready 业务消费者读取
```

Container、Shipment 与 Cargo 的关联通过现有 typed reference / 关系模型承接；Container 不直接拥有 `s0a`。第一条薄片必须使用当前 V2 目录允许的 scope：`s0a` 适用于 `shipment`、`replenishment_order`、`cargo`，不适用于 `container`。

负责人已选择建立**稳定 Cargo 业务身份**：新增稳定 Cargo identity，allocation/assessment/decision 都通过 typed reference 关联到该身份；allocation 版本变化只产生新快照，不改变 Cargo 生命周期身份。禁止把 `containerRecordId` 或 allocation set UUID 冒充长期 Cargo scopeId。该身份模型是第一条薄片的前置，不在 V2 kernel 内隐式推导。

Cargo identity 的业务粒度已进一步确认：**Cargo = Shipment cargo line（出运货物行）**。每条出运货物行拥有稳定 Cargo identity；它通过 Shipment 归属和现有 typed reference 关联一个或多个 Container allocation。Container allocation 的新增、替换或版本变化只产生 allocation snapshot，不改变 Cargo identity。Cargo Ready assessment、decision、V2 fact adapter 和 `cargo` scope flow 都以该 Cargo identity 为主键，不以 Container ID、allocation set UUID 或备货行 ID 冒充 Cargo identity。Cargo identity 在出运货物行建立时创建；跨 Shipment 关联不通过隐式合并实现，必须由正式 typed reference 表达并受租户隔离。

V2 Cargo Ready 的合规 decision 也以 Cargo identity 为主键：每个 Cargo 独立生成 assessment/decision，V2 fact adapter 只消费该 Cargo 的 accepted decision。现有 Container 级 assessment/decision 不扇出多个 Cargo flow，不作为 V2 Cargo Ready 运行时权威；它们保留为历史/非 V2 运行记录，不迁移生产数据。V2 正式入口不再使用 Container 级 decision。

ShipmentCargoLine 的普通版本更正沿用同一个 Cargo identity：allocation、assessment、decision 和 lifecycle flow 不因普通字段更正而重建。只有实质替换为另一业务货物时才建立新的 Cargo identity；实质替换必须有明确业务判据、typed reference、审计和重新形成 Cargo Ready decision，不能仅凭 `supersedesCargoLineId` 自动判定为新 Cargo。

第一条薄片还必须先锁定 Cargo Ready 权威事实链：当前代码中可见的合规 assessment/decision 与 V2 CanonicalEvent、domainFactId、evidenceRefs 的关系必须由正式实现契约明确，不得假设存在一个未核实的 `CargoReadinessFact` 表或隐式事实。

负责人已选择方案 1：**复用现有合规 decision，由业务编排层生成 V2 CanonicalEvent；V2 kernel 不重复执行 Cargo Ready 合规判断。**

正式事实链为：

```text
Cargo Ready assessment
→ 合规 decision = accepted
→ 编排层在同一业务事务中生成已接受 CanonicalEvent
→ V2 kernel apply
→ cargo.currentNodeCode = S0A_CARGO_READY
```

约束：

- 合规模块继续拥有适用性、证据有效性、规则版本和 PASS/WARN/BLOCK/UNKNOWN 判断；
- 只有满足已定 decision、租户、cargo scope、证据、规则快照和幂等条件时，编排层才能生成 `cargo_ready` CanonicalEvent；
- CanonicalEvent 的 `domainFactId` 必须指向可追溯的合规 decision 或其明确的 V2 事实适配记录，不能指向任意 UUID；
- event 的 `authorityPolicyRef`、`source.system/reference`、`evidenceRefs`、`data.facts` 和规则快照必须由 decision 真实派生；
- V2 kernel 只复核事件契约、scope、来源事实、证据、版本、显式状态边、幂等和审计，不再次计算 Cargo Ready 专业结论；
- 合规 decision 不是生命周期完成本身；只有 V2 event apply 成功后，`s0a` 才进入 completed；
- decision 已通过但 V2 apply 失败时，必须保留可重试的原始幂等请求和结构化缺口，不把 decision 伪装成生命周期完成；
- decision 过期、撤销、证据失效或租户/scope 不一致时，禁止生成或应用 `cargo_ready` event。
- Cargo Ready decision 的推进门槛已确认：只有无条件 `approved` 才能生成 `cargo_ready` CanonicalEvent 并完成 `s0a`；`approved_with_conditions` 不得直接推进，必须先履行条件、重新核验事实和证据，并形成新的可接受 `approved` decision。条件不能被降级为仅提示，也不能在 `s0a` 完成后补做。

负责人已选择新增由业务编排层持有的 **V2 fact adapter / authority projection**。该 adapter 组合现有 assessment、accepted decision、规则版本/快照和证据，提供稳定的 `domainFactId`、`authorityPolicyRef`、`source.system/reference`、`evidenceRefs` 与 `data.facts`；它只做事实适配和权威投影，不重新执行 Cargo Ready 合规判断。V2 kernel 只验证 adapter 产出的事件契约、scope、来源、证据、版本、状态边、幂等和审计。

权威字段映射已确认采用 **decision 作为权威根**：

- `domainFactId` 指向稳定的 Cargo Ready accepted decision；
- `authorityPolicyRef` 使用 decision 实际采用的规则版本/策略引用；
- `source.system` 固定为 `compliance-management`；
- `source.reference` 使用 decision ID；
- `data.facts` 保存 decision code、assessment 引用、规则快照摘要、Cargo identity、证据引用和已核验事实；
- assessment ID、rule snapshot 和 decision ID 必须通过 typed reference/结构化字段保持可追溯，不能用任意 UUID 拼接；
- 只有无条件 `approved` decision 才能由 adapter 生成 `cargo_ready` event。

负责人已确认：Cargo Ready decision、V2 fact adapter、CanonicalEvent、V2 flow apply 和追加审计必须在同一数据库 Unit of Work/事务中原子提交。任何一步失败，decision、event、flow、node instance 和 audit 一并回滚；不采用 decision 先提交再异步补生命周期的 outbox 语义。重试必须复用同一业务幂等键，不能产生“合规已通过但 s0a 未完成”的长期业务状态。

选择原因：

- 保持已确认的 30 节点 scope 语义，不把货物准备事实错误挂到 Container；
- 能同时验证 cargo scope、事实、证据、状态推进、审计和读取投影；
- 不需要先构造 30 节点空看板；
- 失败时可以明确返回缺口，不影响其他工作台；
- 为后续 Shipment/Container 跨对象事实建立清楚边界。

第一条薄片不宣称整套 V2 完成，也不自动接通后续所有节点。

## 8. 复用与重写清单

### 复用

- Identity 与 capability；
- Evidence 与 evidenceRefs；
- Shipment/Container 主数据和 typed references；
- Work handoff/task collaboration；
- Rule management；
- Prisma/PostgreSQL 迁移基础；
- Web workbench shell 和现有 Cargo Ready 消费者形状。

### 重写

- V2 lifecycle application boundary；
- V2 canonical event/fact validation；
- V2 repository/application audit；
- V2 projection；
- V1 consumer isolation/removal；
- 结算、复盘、归档事实门槛；
- 区域清关模拟的显式成员语义（如该消费者仍在当前范围）。

### 不纳入本次

- 已有海运四维业务逻辑整体重写；
- 异常 14 场景完整自动检测；
- 全量清关规则生产发布；
- 全部 Workbench UI 重构；
- 生产数据清理或迁移。

## 9. 验收标准

只有以下条件满足，才进入正式 V2 业务开发：

1. 新建生命周期只能通过 V2 kernel；
2. V1 没有运行时写入口；
3. V1 没有运行时读入口；
4. V1 不被转换、不被 fallback；
5. V2 schema 与 application boundary 一致；
6. source fact 与 event domain/evidence 精确绑定；
7. 结算/复盘/归档有明确可信事实门槛；
8. 旧 V1 operational view 不读取 V2；
9. Cargo Ready 第一条 V2 业务薄片完成真实读写闭环；
10. 静态检查能阻止新的 V1 runtime import；
11. 独立复审没有未处置的 V2 kernel blocker。

这不等同于 B1～B4 完成，也不等同于所有 30 节点业务消费者已交付。

## 10. 设计内的方案取舍

### 方案 A：继续修现有 lifecycle-control

优点：改动较少。  
缺点：V1/V2、旧消费者和新边界继续交织，修复会持续外溢。放弃。

### 方案 B：重写 V2 lifecycle kernel，复用外围能力

优点：边界清楚、可测试、能快速接入第一条真实业务薄片，同时保留既有 Identity/Evidence/Shipment/Task/Rule 基础。采用。

### 方案 C：全仓重写

优点：理论上最干净。  
缺点：丢失大量已验证能力，周期和风险都显著扩大。放弃。
