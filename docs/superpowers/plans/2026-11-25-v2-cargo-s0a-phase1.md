# V2 Cargo 到 S0A 阶段 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 交付第一条可真实落库、可审计、可重试的 V2 业务闭环：`ShipmentCargoLine → stable Cargo identity → approved Cargo Ready decision → V2 cargo_ready event → s0a completed → projection/receipt`。

**Architecture:** 本阶段只重写生命周期内核支撑第一条 Cargo scope 薄片，不重写整个项目、不处理全量 30 节点消费者。复用 Identity、Evidence、Shipment/Container、Rule management、Prisma/PostgreSQL 和现有 Cargo Ready 外围能力；新增稳定 Cargo identity、per-Cargo decision、V2 fact adapter 和最小 V2 kernel apply 边界。decision、adapter、CanonicalEvent、V2 flow/node/audit 在同一数据库 Unit of Work 中原子提交。

**Tech Stack:** TypeScript, NestJS, Prisma/PostgreSQL, JSON Schema, generated TypeScript contracts, Vitest, pnpm.

**Spec:** `docs/superpowers/specs/2026-11-23-v2-lifecycle-kernel-rewrite-design.md`

## Global Constraints

- 第一条薄片固定为 `cargo scope → s0a cargo_ready`；不得把 `s0a` 重新定义为 Container 节点。
- Cargo identity = `ShipmentCargoLine` 的稳定业务身份；allocation 版本变化不改变 Cargo identity。
- 普通 Cargo line version/supersession 更正沿用 Cargo identity；只有实质替换才建立新 identity，不能仅凭 `supersedesCargoLineId` 自动判定。
- V2 每个 Cargo 独立 assessment/decision；Container 级旧 decision 不扇出多个 Cargo flow，只保留为历史/非 V2 运行记录。
- 只有无条件 `approved` decision 才能生成 `cargo_ready` CanonicalEvent 并完成 `s0a`；`approved_with_conditions` 必须先履行条件并重新形成 approved decision。
- `domainFactId` 指向 decision ID；`source.system=compliance-management`；`source.reference=decision ID`；`authorityPolicyRef` 使用真实规则/策略引用；`data.facts` 保存 assessment、规则快照、Cargo 和证据事实。
- decision、V2 fact adapter、CanonicalEvent、flow/node/audit 必须同一事务原子提交；失败全部回滚；重试复用同一业务幂等键。
- 新 flow 只创建 `definitionVersion=2`、`scopeType=cargo`、`scopeId=cargoId` 的 V2 运行实例。
- 本阶段不删除 V1、不迁移/删除生产数据、不处理全量 V1 退出、不做全量 30 节点业务消费者、不做通用状态看板。
- 本阶段不自动修复当前 V2 worktree 中已有的其他 blocker；只处理本阶段实际触及的 Cargo/s0a 边界。

## Review Focus

- 同一个 Container 中有多个 Cargo line 时，Cargo A 的 decision/event 不能推进 Cargo B。
- Cargo line 普通版本更正不能重建 Cargo identity；实质替换必须显式给出 replacement reason 并新建 identity。
- 条件通过、撤销 decision、过期 decision、失效 evidence、错误 tenant/scope、规则版本不匹配都不能完成 s0a。
- decision 已 accepted 但 event/flow/audit 任一步失败时，数据库不能留下半状态；同幂等键重试必须返回首次结果。
- Cargo projection 不能把 Cargo s0a 完成误显示为 Container 生命周期完成，也不能经过 V1 14 节点投影。

---

### Task 1: Stable Cargo identity

**Files:**
- Modify: `database/schema.prisma`
- Create: append-only migration under `database/migrations/`
- Modify/create: `apps/api/src/modules/shipment-registry/**` Cargo identity port/repository
- Modify: `packages/contracts/schemas/v2/common.schema.json` and generated V2 types
- Test: Cargo identity domain and PostgreSQL integration tests

**Interfaces:**
- Produces `CargoIdentityV2 = { cargoId, tenantId, shipmentId, cargoLineId, identityVersion }`.
- Produces `getOrCreateCargoIdentity(tenantId, cargoLineId, actorId)` and explicit `replaceCargoIdentity(input)` ports.

- [ ] **Step 1: Write failing tests**
  - New ShipmentCargoLine creates one stable Cargo identity.
  - Re-reading and ordinary line supersession returns the same `cargoId`.
  - Explicit replacement reason creates a new `cargoId` and preserves the predecessor reference.
  - Wrong tenant/shipment/cargo line is rejected.
  - Allocation snapshot version changes do not change `cargoId`.
- [ ] **Step 2: Run RED**
  - `pnpm --filter @logix/api exec vitest run src/modules/shipment-registry/domain/cargo-identity.test.ts src/modules/shipment-registry/infrastructure/prisma-cargo-identity.repository.integration.test.ts`
  - Expected: FAIL because stable Cargo identity is absent.
- [ ] **Step 3: Implement minimum identity model/port/migration**
  - Add the smallest append-only identity table/relations needed; do not rewrite historical Cargo lines or allocation snapshots.
  - Enforce tenant + ShipmentCargoLine uniqueness and predecessor/replacement references.
- [ ] **Step 4: Run GREEN and schema checks**
  - Re-run the focused tests.
  - Run `pnpm db:generate` and `pnpm data-dictionary:check`.
  - Expected: identity, isolation, ordinary correction and replacement tests pass.
- [ ] **Step 5: Commit**
  - `git commit -m "feat(cargo): add stable cargo identity"`

### Task 2: Per-Cargo Cargo Ready decision

**Files:**
- Modify: `apps/api/src/modules/compliance-management/domain/cargo-ready-compliance.ts`
- Modify: `apps/api/src/modules/compliance-management/application/evaluate-cargo-ready-compliance.service.ts`
- Modify: `apps/api/src/modules/compliance-management/infrastructure/prisma-cargo-ready-compliance.repository.ts`
- Modify: `database/schema.prisma` and append-only migration if required
- Test: per-Cargo decision unit and integration tests

**Interfaces:**
- Consumes `CargoIdentityV2` and existing Evidence/Rule ports.
- Produces per-Cargo assessment/decision records with Cargo identity, decision code, evidence refs, rule snapshot ref, actor and version.
- Produces `isCargoReadyDecisionEligible(decision, now, evidence, ruleSnapshot): boolean`, true only for current unconditional `approved`.

- [ ] **Step 1: Write failing tests**
  - Two Cargo lines in one Container can hold independent decisions.
  - Cargo A decision cannot be read/applied for Cargo B.
  - `approved` is eligible; `approved_with_conditions` is not.
  - Withdrawn, expired, invalid-evidence and wrong-rule-version decisions are not eligible.
  - Existing Container-level records never become V2 Cargo authority.
- [ ] **Step 2: Run RED**
  - `pnpm --filter @logix/api exec vitest run src/modules/compliance-management/domain/cargo-ready-compliance.test.ts src/modules/compliance-management/application/cargo-ready-per-cargo.service.test.ts`
  - Expected: FAIL because current decision scope is Container-based.
- [ ] **Step 3: Implement per-Cargo boundary**
  - Add Cargo identity to new assessment/decision commands and records.
  - Keep old Container records outside the V2 runtime path; do not fan them out.
  - Make eligibility explicit and server-side.
- [ ] **Step 4: Run GREEN**
  - Focused unit/application tests plus the real PostgreSQL per-Cargo integration test.
  - Expected: all decision isolation and eligibility tests pass.
- [ ] **Step 5: Commit**
  - `git commit -m "feat(compliance): scope cargo ready decisions per cargo"`

### Task 3: V2 fact adapter and atomic `cargo_ready → s0a`

**Files:**
- Create: `apps/api/src/modules/cargo-ready-lifecycle/application/cargo-ready-v2-fact-adapter.ts`
- Create: `apps/api/src/modules/cargo-ready-lifecycle/application/decide-cargo-ready-and-apply-v2.service.ts`
- Create: typed ports/DTOs under `apps/api/src/modules/cargo-ready-lifecycle/`
- Modify: existing compliance lifecycle orchestration only at the integration boundary
- Test: adapter unit and real PostgreSQL atomicity tests

**Interfaces:**
- `CargoReadyV2FactAdapter.toAcceptedEvent(input): AcceptedCanonicalEventV2`.
- `DecideCargoReadyAndApplyV2Service.execute(command): Promise<ApplicationReceiptV2>`.
- Input binds tenant, Cargo identity, accepted decision, assessment, evidence, rule snapshot, actor, trace and idempotency key.

- [ ] **Step 1: Write failing adapter/transaction tests**
  - Maps `domainFactId` and `source.reference` to decision ID; `source.system` to `compliance-management`; preserves policy, evidence, Cargo and rule facts.
  - Rejects non-approved, stale, withdrawn, wrong Cargo, wrong tenant and invalid evidence.
  - One transaction commits decision/event/flow/node/audit together.
  - Injected failure at each stage rolls back all writes.
  - Same business idempotency key returns the first receipt without duplicates.
- [ ] **Step 2: Run RED**
  - `pnpm --filter @logix/api exec vitest run src/modules/cargo-ready-lifecycle/application/cargo-ready-v2-fact-adapter.test.ts src/modules/cargo-ready-lifecycle/infrastructure/cargo-ready-v2-atomic.integration.test.ts`
  - Expected: FAIL because adapter and atomic orchestration are absent.
- [ ] **Step 3: Implement adapter and Unit of Work**
  - Adapter projects facts only; it never reruns compliance rules.
  - Share one Prisma transaction across decision, event, V2 flow apply, node instance and audit.
  - Reject arbitrary UUIDs and incomplete authority/source/evidence fields.
- [ ] **Step 4: Run GREEN**
  - Focused tests and real PostgreSQL atomicity tests must pass.
- [ ] **Step 5: Commit**
  - `git commit -m "feat(cargo-ready): atomically apply cargo decision to V2"`

### Task 4: Minimal V2 Cargo projection and receipt

**Files:**
- Create/modify: `apps/api/src/modules/lifecycle-kernel/application/**`
- Create/modify: `apps/api/src/modules/lifecycle-kernel/infrastructure/**`
- Modify: `packages/contracts/schemas/v2/**` only for the Cargo apply/projection boundary
- Modify: existing Cargo Ready API adapter only as needed
- Test: V2 Cargo projection/API integration tests

**Interfaces:**
- `initialize({ tenantId, scopeType: "cargo", scopeId: cargoId, actorId }) -> FlowV2`.
- `apply({ tenantId, scopeType: "cargo", scopeId: cargoId, eventId, expectedVersion, idempotencyKey, actorId, traceId }) -> ApplicationReceiptV2`.
- `get({ tenantId, scopeType: "cargo", scopeId: cargoId }) -> LifecycleProjectionV2`.

- [ ] **Step 1: Write failing projection tests**
  - Cargo flow initializes with V2 and accepts only an accepted `cargo_ready` event.
  - Successful apply completes `s0a` and returns receipt/audit.
  - Missing evidence, wrong scope, stale decision, duplicate/changed idempotency and failed apply do not complete s0a.
  - Projection exposes Cargo identity, current node, evidence, decision, gaps and retry; it does not claim Container lifecycle completion.
- [ ] **Step 2: Run RED**
  - `pnpm --filter @logix/api exec vitest run src/modules/lifecycle-kernel/application/cargo-scope-projection.test.ts src/modules/lifecycle-kernel/infrastructure/cargo-scope-projection.integration.test.ts`
  - Expected: FAIL because the minimal Cargo V2 projection boundary is absent.
- [ ] **Step 3: Implement minimum kernel boundary**
  - Reuse existing V2 catalog and explicit transition logic where correct, but expose only the Cargo/s0a slice.
  - Keep Domain framework-free; enforce tenant/scope/version/idempotency and append audit.
- [ ] **Step 4: Run GREEN**
  - Focused Cargo projection tests and real PostgreSQL tests pass.
- [ ] **Step 5: Commit**
  - `git commit -m "feat(lifecycle): deliver cargo scope s0a projection"`

### Task 5: Phase 1 gate and independent review

**Files:**
- Modify: only Phase 1 Cargo/V2 files and generated artifacts
- Test: focused contract, Cargo identity, per-Cargo decision, atomic apply and projection gates

- [ ] **Step 1: Run Phase 1 gates**
  - `pnpm repo:check && pnpm contract:check && pnpm contract:drift && pnpm db:generate && pnpm data-dictionary:check`.
  - Serial API focused unit tests and Web affected tests if an existing Cargo Ready UI is changed.
  - Real PostgreSQL Cargo identity/decision/atomic/projection integration tests.
  - `pnpm build`.
- [ ] **Step 2: Run Cargo Ready E2E only if UI changed**
  - `pnpm --filter @logix/web exec playwright test e2e/cargo-ready-workbench.spec.ts --workers=1`.
  - Expected: Cargo identity and `s0a` receipt are visible; Container/V1 ambiguity is not presented as completion.
- [ ] **Step 3: Fresh independent review**
  - Review only Phase 1 against the design and Review Focus.
  - `writes: none`; no expansion into V1 retirement or later nodes.
- [ ] **Step 4: Fix blockers once**
  - Each blocker/important finding gets RED→GREEN regression and the focused suite reruns.
- [ ] **Step 5: Commit final Phase 1 evidence**
  - `git commit -m "feat(cargo-ready): close V2 cargo to s0a phase"`

## Deferred After Phase 1

- Full V2 lifecycle kernel coverage beyond `s0a`.
- V1 runtime retirement and old-consumer removal.
- All 14 exception scenarios.
- Full customs matrix production publication.
- Complete cost/metrics model.
- Full UI consumer migration.
- Final V2-only project switch gate.

## Completion Definition

Phase 1 is complete when one real ShipmentCargoLine has a stable Cargo identity, an independent unconditional approved Cargo Ready decision, an atomically created/accepted V2 event, a V2 cargo flow with `s0a` completed, an auditable receipt/projection, deterministic retry behavior, and no Container-level or V1 state is falsely presented as Cargo completion.
