# V2 生命周期内核重写 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 基于稳定 `Cargo = ShipmentCargoLine` 身份重写 V2 生命周期内核，移除 V1 运行面，并完成第一条 `cargo scope → s0a cargo_ready` 正式业务薄片。

**Architecture:** 复用 Identity、Evidence、Shipment/Container、Work handoff、Rule management、Prisma/PostgreSQL 和 Web shell；重写 lifecycle kernel 的 domain/application/repository/projection 边界。Cargo Ready 由合规 decision 负责专业判断，V2 fact adapter 把 accepted decision 投影为可信 CanonicalEvent；decision、adapter、event、V2 apply、flow/node/audit 在同一数据库 Unit of Work 中原子提交。V1 runtime read/write/conversion/fallback 全面退出，历史只保留为不可运行档案。

**Tech Stack:** TypeScript, NestJS, Prisma/PostgreSQL, JSON Schema, generated TypeScript contracts, Vitest, Node test runner, pnpm, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-23-v2-lifecycle-kernel-rewrite-design.md`

## Global Constraints

- V2 是唯一生命周期目录：27 个编号节点 + 3 个管理节点，共 30 个节点。
- V2 只有一个 `currentNodeCode` 和一张显式状态图；不得保留 `detailedNodeCode`、第二个当前状态或 V1 平行状态机。
- 第一条正式薄片固定为 `cargo scope → s0a cargo_ready`；不得把 `s0a` 重新定义为 Container 节点。
- Cargo identity = `ShipmentCargoLine` 的稳定业务身份；allocation 版本变化不改变 Cargo identity。
- V2 每个 Cargo 独立 assessment/decision；Container 级旧 decision 只保留历史/非 V2 运行记录，不扇出多个 Cargo flow。
- 只有无条件 `approved` Cargo Ready decision 才能生成 `cargo_ready` CanonicalEvent 并完成 `s0a`；`approved_with_conditions` 必须先履行条件并重新形成 approved decision。
- `domainFactId` 指向 Cargo Ready accepted decision；`authorityPolicyRef` 使用实际规则/策略引用；`source.system=compliance-management`；`source.reference=decision ID`；`data.facts` 保存 assessment/rule/Cargo/evidence 事实。
- Cargo Ready decision、V2 fact adapter、CanonicalEvent、V2 apply、flow/node/audit 必须在同一数据库 Unit of Work/事务中原子提交；失败全部回滚，重试复用同一幂等键。
- V1 不再运行、不再写入、不再被运行时读取、不再转换、不再提供 fallback；历史 V1 数据、审计、迁移和 fixture 不删除、不参与运行时。
- 新运行实例只使用 `definitionVersion=2`、`scopeType`、`scopeId` 和 V2 node/system enum。
- 不执行生产数据删除、生产数据迁移、生产部署或外部系统变更。
- 不在本计划交付 B1～B4 全量业务闭环、14 场景自动识别、完整成本指标、多国生产法规发布或通用 30 状态看板。
- 当前 V2 worktree 未提交的 blocker 修复不自动混入本计划；执行从干净的已提交 V2 基线建立独立工作区，逐项按本计划验证和决定。

## Review Focus

- 同一 ShipmentCargoLine 的普通 version/supersession 更正必须沿用 Cargo identity；只有实质替换才建立新 identity，且不能仅凭 `supersedesCargoLineId` 自动判定。
- Container 中有多条 Cargo line 时，单个 Cargo decision/event 不能扇出或推进其他 Cargo；租户、Shipment、Cargo、Container typed reference 必须精确隔离。
- `approved_with_conditions`、撤销 decision、过期 assessment、失效 evidence、规则版本不匹配都必须阻止 `s0a`，不能只显示提示。
- decision 已接受但 CanonicalEvent/flow apply 任一步失败时，整个事务不得留下“合规已通过但生命周期未完成”的半状态；同幂等键重试必须得到同一结果。
- V2 Cargo projection 不能被旧 Container/V1 operational view、V1 node sequence 或旧 task consumer 重新解释；V1 历史档案不能回流运行时。

---

### Task 1: 建立稳定 Cargo identity 与 typed reference

**Files:**
- Modify: `database/schema.prisma`（ShipmentCargoLine/Cargo identity/typed reference 相关模型）
- Create: append-only migration under `database/migrations/`
- Modify: `apps/api/src/modules/shipment-registry/**` 的 Cargo line/identity port 与 repository
- Modify: `packages/contracts/schemas/v2/common.schema.json` 与生成类型
- Test: Cargo identity domain/repository/migration integration tests

**Interfaces:**
- Consumes: 现有 `ShipmentCargoLine`、Shipment、Container allocation、tenant scope。
- Produces: `CargoIdentityV2`，至少包含 `{ cargoId, tenantId, shipmentId, cargoLineId, identityVersion }`；稳定 `cargoId` 创建/读取 port；普通 line version 更正沿用 `cargoId`，实质替换显式创建新 identity。

- [ ] **Step 1: Write failing Cargo identity tests**
  - 新建 ShipmentCargoLine 时产生稳定 Cargo identity。
  - 同一 line 的普通 version/supersession 更正返回同一 `cargoId`。
  - 实质替换路径必须显式声明 replacement reason 并产生新 `cargoId`。
  - 不同 tenant、不同 shipment 或不同 cargo line 不能读取彼此 identity。
  - Container allocation 版本变化不能改变 Cargo identity。
- [ ] **Step 2: Run RED tests**
  - Run: `pnpm --filter @logix/api exec vitest run src/modules/shipment-registry/domain/cargo-identity.test.ts src/modules/shipment-registry/infrastructure/prisma-cargo-identity.repository.integration.test.ts`
  - Expected: FAIL，因为当前没有稳定 Cargo identity 模型/port。
- [ ] **Step 3: Implement minimal Cargo identity model and port**
  - 追加最小 migration；不删除或改写历史 Cargo line。
  - 让 Cargo identity 按 ShipmentCargoLine 创建，使用 tenant + line typed reference；allocation 只保存关联快照。
  - 将“普通更正沿用 identity”和“实质替换新 identity”写入 domain guard，不用字符串或 `supersedesCargoLineId` 单独推断。
- [ ] **Step 4: Run GREEN tests and migration checks**
  - Run: `pnpm --filter @logix/api exec vitest run src/modules/shipment-registry/domain/cargo-identity.test.ts src/modules/shipment-registry/infrastructure/prisma-cargo-identity.repository.integration.test.ts`
  - Run: `pnpm db:generate && pnpm data-dictionary:generate && pnpm data-dictionary:check`
  - Expected: Cargo identity/tenant/reference/concurrency tests pass; empty/upgrade migration succeeds.
- [ ] **Step 5: Commit**
  - `git add database/schema.prisma database/migrations database/dictionary packages/contracts apps/api/src/modules/shipment-registry`
  - `git commit -m "feat(cargo): add stable cargo identity"`

### Task 2: 将 Cargo Ready assessment/decision 改为 per-Cargo 运行面

**Files:**
- Modify: `apps/api/src/modules/compliance-management/domain/cargo-ready-compliance.ts`
- Modify: `apps/api/src/modules/compliance-management/application/evaluate-cargo-ready-compliance.service.ts`
- Modify: `apps/api/src/modules/compliance-management/infrastructure/prisma-cargo-ready-compliance.repository.ts`
- Modify: `database/schema.prisma` and append-only migration if required
- Test: compliance domain/application/integration tests

**Interfaces:**
- Consumes: Task 1 `CargoIdentityV2` and existing evidence/rule management.
- Produces: per-Cargo assessment/decision commands and records; accepted decision carries Cargo identity, assessment reference, evidence refs, rule snapshot reference, decision code, actor and version.

- [ ] **Step 1: Write failing per-Cargo decision tests**
  - One container with two Cargo lines can hold two independent assessments/decisions。
  - Decision for Cargo A cannot be read or applied to Cargo B.
  - `approved` is eligible; `approved_with_conditions` is not eligible for V2 event generation.
  - Withdrawn/expired/invalid-evidence decisions are not eligible.
  - Existing Container-level records are not used as V2 Cargo decision authority.
- [ ] **Step 2: Run RED tests**
  - Run: `pnpm --filter @logix/api exec vitest run src/modules/compliance-management/domain/cargo-ready-compliance.test.ts src/modules/compliance-management/application/cargo-ready-per-cargo.service.test.ts`
  - Expected: FAIL because current assessment/decision is Container-scoped.
- [ ] **Step 3: Implement per-Cargo decision boundary**
  - Add Cargo identity to assessment/decision records and commands.
  - Keep historical Container-level records readable only by explicit history tooling; no V2 runtime fallback or fan-out.
  - Make eligibility a domain function such as `isCargoReadyDecisionEligible(decision, now, evidence, ruleSnapshot)`; only unconditional approved returns true.
- [ ] **Step 4: Run GREEN and real DB tests**
  - Run focused domain/application tests.
  - Run: `pnpm --filter @logix/api test:integration -- src/modules/compliance-management/infrastructure/cargo-ready-per-cargo.integration.test.ts`
  - Expected: per-Cargo isolation, eligibility, evidence and replay pass.
- [ ] **Step 5: Commit**
  - `git add apps/api/src/modules/compliance-management database/schema.prisma database/migrations database/dictionary`
  - `git commit -m "feat(compliance): make cargo ready decisions cargo-scoped"`

### Task 3: Implement V2 Cargo fact adapter and atomic decision-to-event transaction

**Files:**
- Create: `apps/api/src/modules/cargo-ready-lifecycle/application/cargo-ready-v2-fact-adapter.ts`
- Create: `apps/api/src/modules/cargo-ready-lifecycle/application/decide-cargo-ready-and-apply-v2.service.ts`
- Create: typed port/DTO files under `apps/api/src/modules/cargo-ready-lifecycle/`
- Modify: existing compliance lifecycle orchestration only to call the new unit-of-work port
- Modify: `database/schema.prisma` only if a minimal decision/event link is required
- Test: adapter unit tests, atomic transaction integration tests

**Interfaces:**
- Consumes: Task 1 Cargo identity; Task 2 accepted per-Cargo decision; evidence reader; rule snapshot; V2 kernel `apply` port.
- Produces: `CargoReadyV2FactAdapter.toAcceptedEvent(input) -> AcceptedCanonicalEventV2`; `DecideCargoReadyAndApplyV2Service.execute(command) -> V2ApplicationReceipt`.

- [ ] **Step 1: Write failing adapter and atomicity tests**
  - Adapter maps `domainFactId` to decision ID, `source.system` to `compliance-management`, `source.reference` to decision ID, policy to actual rule/policy reference, and facts to structured decision/assessment/rule/Cargo/evidence snapshot.
  - Non-approved decision, stale decision, invalid evidence, wrong tenant or wrong Cargo is rejected.
  - Decision + event + V2 flow + node instance + audit commit together.
  - Injected failure after decision, after event, or after flow apply leaves no accepted decision/event/flow partial state.
  - Same business idempotency key replay returns first receipt and creates no duplicate event/decision.
- [ ] **Step 2: Run RED tests**
  - Run: `pnpm --filter @logix/api exec vitest run src/modules/cargo-ready-lifecycle/application/cargo-ready-v2-fact-adapter.test.ts src/modules/cargo-ready-lifecycle/infrastructure/cargo-ready-v2-atomic.integration.test.ts`
  - Expected: FAIL because adapter and shared Unit of Work do not exist.
- [ ] **Step 3: Implement adapter and Unit of Work**
  - Adapter only projects accepted facts; it must not rerun compliance rules.
  - Introduce a transaction context/Unit of Work that lets compliance decision, adapter event creation, V2 apply and append-only audit share one Prisma transaction.
  - Preserve decision/event/audit linkage for traceability; reject arbitrary UUID and missing policy/source/evidence fields.
- [ ] **Step 4: Run GREEN tests**
  - Run focused adapter tests and real PostgreSQL atomicity tests.
  - Expected: all failure injection, rollback, idempotency and mapping tests pass.
- [ ] **Step 5: Commit**
  - `git add apps/api/src/modules/cargo-ready-lifecycle apps/api/src/modules/compliance-lifecycle-orchestration apps/api/src/modules/compliance-management database/schema.prisma database/migrations`
  - `git commit -m "feat(lifecycle): atomically apply cargo ready decisions to V2"`

### Task 4: Rewrite and expose the V2 lifecycle kernel

**Files:**
- Create or replace: `apps/api/src/modules/lifecycle-kernel/domain/**`
- Create or replace: `apps/api/src/modules/lifecycle-kernel/application/**`
- Create or replace: `apps/api/src/modules/lifecycle-kernel/infrastructure/prisma-lifecycle-kernel.repository.ts`
- Create: `apps/api/src/modules/lifecycle-kernel/presentation/**` only if the first Cargo Ready consumer requires HTTP
- Modify: `packages/contracts/schemas/v2/**`, `packages/contracts/generated/contracts-v2.d.ts`
- Test: domain, schema/application compatibility, repository integration tests

**Interfaces:**
- Consumes: V2 catalog/events/schemas; Cargo identity; Cargo Ready V2 adapter; Identity/Evidence/Rule ports.
- Produces:
  - `initialize(scope: {tenantId, scopeType, scopeId, actorId}) -> Promise<FlowV2>`;
  - `apply(command: {tenantId, scopeType, scopeId, eventId, expectedVersion, idempotencyKey, actorId, traceId, ruleSetCode?}) -> Promise<ApplicationReceiptV2>`;
  - `get(scope: {tenantId, scopeType, scopeId}) -> Promise<LifecycleProjectionV2>`.

- [ ] **Step 1: Write failing kernel tests**
  - Cargo scope initializes at the catalog-appropriate node and can apply `cargo_ready → s0a` only with an accepted event.
  - Schema-valid accepted event passes the application boundary; missing authority/source/data/evidence is rejected by both schema and service.
  - Source fact must match event domain, authority, time, evidence and tenant exactly.
  - Parallel nodes, orthogonal exceptions, transport completion and management track preserve one main current node.
  - Settlement requires bill/amount/currency/reconciliation facts; archive requires settlement and applicable review.
  - Version conflict, same-key replay, changed-payload conflict and rejection audit are stable.
- [ ] **Step 2: Run RED kernel tests**
  - Run: `pnpm --filter @logix/api exec vitest run src/modules/lifecycle-kernel/domain src/modules/lifecycle-kernel/application`
  - Expected: FAIL against the mixed existing V1/V2 boundaries.
- [ ] **Step 3: Implement kernel domain and application boundary**
  - Move/rewrite runtime logic behind V2-only ports; no V1 enum, sequence, repository or fallback imports.
  - Use catalog metadata for explicit transitions; keep decision, fact, evidence and rule snapshots in receipts/audit.
  - Keep Domain framework-free and make repository transaction boundaries explicit.
- [ ] **Step 4: Run GREEN domain/schema tests**
  - Run: focused kernel tests, `pnpm contract:generate`, `pnpm contract:check`, `pnpm contract:drift`.
  - Expected: V2 schema and application compatibility tests pass.
- [ ] **Step 5: Run GREEN PostgreSQL tests**
  - Run: `pnpm --filter @logix/api test:integration -- src/modules/lifecycle-kernel/infrastructure/*.integration.test.ts`
  - Expected: empty schema, V2 scope, event/fact binding, transaction, audit and concurrency tests pass.
- [ ] **Step 6: Commit**
  - `git add apps/api/src/modules/lifecycle-kernel packages/contracts database/schema.prisma database/migrations database/dictionary`
  - `git commit -m "feat(lifecycle): rewrite the V2 lifecycle kernel"`

### Task 5: Remove V1 runtime and route old consumers away from V1

**Files:**
- Modify/delete runtime registration: `apps/api/src/modules/lifecycle-control/**` V1 providers/controllers/repositories
- Modify: `apps/api/src/modules/shipment-registry/infrastructure/prisma-container-operational-view.repository.ts`
- Modify/delete: V1 lifecycle read services, task node-code adapters and lifecycle APIs
- Modify: `apps/web/src/api/lifecycleNodes.ts`, `lifecycleCurrentNodes.ts` and active consumers
- Modify: `packages/contracts/package.json`, `scripts/generate-contracts.mjs`, V2-only static guard
- Preserve as history-only: V1 fixtures, historical migrations, archival docs and explicit history inspection tools
- Test: V1 absence/static guard tests, consumer isolation integration tests

**Interfaces:**
- Consumes: Task 4 V2 kernel/projection and Task 1 V2-only boundary.
- Produces: no V1 lifecycle write/read/conversion/fallback; old consumer either reads a V2 projection or returns a stable `V2_PROJECTION_REQUIRED` boundary error.

- [ ] **Step 1: Write failing V1 retirement tests**
  - Assert active runtime has no V1 lifecycle provider/route/repository/import.
  - Assert V1 node values and numeric sequence cannot enter new writes.
  - Assert V1 history remains archive-only and cannot initialize/apply/read as runtime state.
  - Assert old Container operational view does not cast V2 flow into V1 14-node projection.
- [ ] **Step 2: Run RED retirement tests**
  - Run: `node --test scripts/check-v2-only-runtime.test.mjs`
  - Run: `pnpm --filter @logix/api exec vitest run src/modules/shipment-registry/infrastructure/prisma-container-operational-view.repository.integration.test.ts src/modules/lifecycle-kernel/application/v1-retirement-boundary.test.ts`
  - Expected: FAIL while V1 runtime consumers remain.
- [ ] **Step 3: Remove V1 runtime paths**
  - Remove V1 module registration, lifecycle read/write routes, V1 sequence adapters, conversion fallback and active V1 contract exports.
  - Update old consumers to V2 projection or explicit disabled boundary; do not silently map V2 to V1.
  - Keep history files only outside active runtime imports.
- [ ] **Step 4: Run GREEN retirement tests**
  - Run: static V2-only guard, API typecheck, affected API/Web tests, V1/V2 projection isolation integration test.
  - Expected: no active V1 runtime path remains.
- [ ] **Step 5: Commit**
  - `git add apps/api apps/web packages/contracts scripts database`
  - `git commit -m "refactor(lifecycle): retire V1 runtime paths"`

### Task 6: Deliver the first Cargo Ready V2 consumer

**Files:**
- Modify: existing Cargo Ready UI/API adapter or create V2-specific consumer under `apps/api/src/modules/cargo-ready-lifecycle/presentation/` and `apps/web/src/api/`
- Modify: existing Cargo Ready workbench only for the minimal V2 projection/decision path
- Test: Cargo Ready application integration, API contract, component and E2E tests

**Interfaces:**
- Consumes: Task 1 Cargo identity; Task 2 per-Cargo decision; Task 3 atomic adapter; Task 4 V2 kernel projection; existing Identity/Evidence/Rule/Web shell.
- Produces: real `cargo scope → s0a` read/write path with decision, evidence, receipt, retry and failure feedback.

- [ ] **Step 1: Write failing Cargo Ready vertical tests**
  - Create Cargo from a ShipmentCargoLine and read its stable identity.
  - Complete assessment and unconditional approved decision; apply V2 event atomically; projection shows `s0a` completed.
  - `approved_with_conditions`, stale decision, invalid evidence, wrong tenant, duplicate command and failed apply remain non-completed and retryable.
  - Existing Container-level Cargo Ready records do not silently drive Cargo V2.
  - UI/API shows Cargo identity, evidence, decision, missing facts, allowed action, receipt and retry path without claiming Container lifecycle completion.
- [ ] **Step 2: Run RED vertical tests**
  - Run: `pnpm --filter @logix/api exec vitest run src/modules/cargo-ready-lifecycle/**/*.test.ts`
  - Run: `pnpm --filter @logix/web exec vitest run src/**/cargoReady*.test.ts`
  - Run: `pnpm --filter @logix/web exec playwright test e2e/cargo-ready-workbench.spec.ts --workers=1`
  - Expected: FAIL because no Cargo-scoped V2 consumer exists.
- [ ] **Step 3: Implement minimal Cargo Ready consumer**
  - Add only the Cargo identity/decision/event/projection flow needed for the first business result.
  - Reuse existing Cargo Ready shell and evidence controls; do not build a generic lifecycle dashboard.
  - Make server-side authorization and object scope authoritative; UI does not infer completion.
- [ ] **Step 4: Run GREEN vertical tests**
  - Run real PostgreSQL Cargo Ready integration tests, API/Web tests and the relevant E2E at desktop/narrow/mobile evidence sizes.
  - Expected: Cargo scope `s0a` path passes; Container/V1 ambiguity is rejected or clearly separated.
- [ ] **Step 5: Commit**
  - `git add apps/api/src/modules/cargo-ready-lifecycle apps/web/src apps/web/e2e database packages/contracts`
  - `git commit -m "feat(cargo-ready): deliver first V2 cargo consumer"`

### Task 7: Final V2 kernel gate and independent review

**Files:**
- Modify: only proven V2 kernel/Cargo Ready/retirement files
- Test: V2-only static guard, contract, serial API/Web unit, real PostgreSQL V2/Cargo tests, build, affected E2E and final review package

**Interfaces:**
- Consumes: Tasks 1–6.
- Produces: a reviewed V2-only kernel ready for subsequent formal business slices; does not claim all B1–B4 completion.

- [ ] **Step 1: Run V2-only contract and repository gates**
  - Run: `pnpm repo:check && pnpm contract:check && pnpm contract:drift && pnpm db:generate && pnpm data-dictionary:check && node --test scripts/check-v2-only-runtime.test.mjs`
  - Expected: all pass with no active V1 runtime import/route/conversion/fallback.
- [ ] **Step 2: Run serial test gates**
  - API unit: `pnpm --filter @logix/api exec vitest run --exclude "**/*.integration.test.ts" --pool=forks --poolOptions.forks.maxForks=1 --poolOptions.forks.minForks=1`.
  - Web unit: `pnpm --filter @logix/web exec vitest run --pool=forks --poolOptions.forks.maxForks=1 --poolOptions.forks.minForks=1`.
  - V2/Cargo PostgreSQL: project integration entrypoint with the V2/Cargo files selected; record any unrelated pre-existing failures separately.
  - Build: `pnpm build`.
- [ ] **Step 3: Run affected E2E**
  - Run Cargo Ready and V2-related E2E with `--workers=1`; capture desktop/narrow/mobile evidence where UI changed.
- [ ] **Step 4: Arrange fresh independent review**
  - Review origin/main..HEAD and the final worktree against this design and the Review Focus list.
  - `writes` must be `none`.
  - Blockers are limited to V2 kernel correctness, Cargo identity/decision authority, V1 retirement, transaction/audit, compatibility and release safety.
- [ ] **Step 5: Fix findings once**
  - Every blocker/important finding gets a regression test RED→GREEN and a serial suite rerun.
  - Do not expand into later business slices.
- [ ] **Step 6: Commit final evidence**
  - `git add` only final plan/brief/generated evidence changes.
  - `git commit -m "refactor(lifecycle): establish V2 kernel as the only runtime"`

## Completion Definition

This plan is complete when:

- Cargo identity is stable at ShipmentCargoLine granularity.
- Per-Cargo Cargo Ready decision and V2 fact adapter exist.
- Decision→adapter→CanonicalEvent→V2 apply→audit is atomic and idempotent.
- V2 kernel owns one directory, one current node and one explicit graph.
- V1 runtime write/read/conversion/fallback paths are removed; history remains archive-only.
- Cargo Ready `cargo scope → s0a` completes a real PostgreSQL/API/UI business path.
- Static V2-only guard prevents new V1 runtime drift.
- Fresh independent review has no unresolved V2 kernel blocker.

This does not claim that all 30 nodes have complete business consumers or that B1–B4 are complete.
