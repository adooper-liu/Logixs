# V1 全面退出与 V2 唯一运行面实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 移除 V1 生命周期的全部运行、写入、读取、转换和兼容面，使 V2 30 节点成为项目唯一生命周期状态机，并以 V2 作为后续正式业务开发入口。

**Architecture:** 保留已提交的 V2 30 节点目录、唯一 `currentNodeCode`、显式状态图、scope、canonical event、事实和审计模型。删除 V1 的运行时状态机、V1 HTTP/应用入口、V1 消费者投影、V1→V2 转换和兼容 fallback；历史 V1 数据、审计和原始文档只保留为不可变历史存档，不再被任何运行时路径读取或写入。旧业务消费者要么改为 V2 查询/动作，要么在没有 V2 消费者时明确停用，不建立第二套兼容层。

**Tech Stack:** TypeScript, NestJS, Prisma/PostgreSQL, JSON Schema, generated TypeScript contracts, Vitest, Node test runner, pnpm, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-17-unified-30-lifecycle-nodes-design.md`；V2 权威契约：`docs/product/domain/CONTAINER_LIFECYCLE_STATE_MACHINE_CONTRACT_V2.md`。

## Global Constraints

- V2 是唯一生命周期目录：27 个编号节点 + 3 个管理节点，共 30 个节点。
- V2 只有一个 `currentNodeCode` 和一张显式状态图；不得保留 `detailedNodeCode`、第二个当前状态或 V1 平行状态机。
- 新运行实例只使用 `definitionVersion=2`、`scopeType`、`scopeId` 和 V2 node/system enum。
- V1 不再运行、不再写入、不再被运行时读取、不再转换、不再提供兼容 fallback 或兼容适配层。
- 历史 V1 数据、历史审计、旧迁移和原始文档不删除，但只作为不可变历史存档；运行时查询、动作和状态推进不得消费它们。
- 不执行生产数据删除、生产数据迁移、生产部署或外部系统变更。
- 没有 V2 消费者的对象 scope 保留为明确“不支持初始化/不支持动作”，不得伪造业务闭环。
- 后续正式业务开发只允许依赖 V2 目录、V2 事件、V2 scope、V2 事实、V2 规则和 V2 审计。
- 本计划不交付 B1～B4 全量业务闭环、14 场景自动识别、完整成本指标、多国生产法规发布或全量 UI 迁移；这些另建后续业务薄片。
- 当前 V2 worktree 中未提交的 blocker 修复（契约来源绑定、结算事实、EU 区域、V1 operational view 等）不得与本计划静默混成一批；执行前从已提交基线建立干净切换工作区，另行决定哪些修复进入本计划。

## Review Focus

- V1 旧读取入口即使面对 V2 `FlowInstance` 也不能把 V2 node/system enum 投影成 V1 14 节点；测试必须证明旧读取路径被移除或明确拒绝。
- V1 旧写入口、旧事件应用和旧任务创建路径不能继续推进任何生命周期状态；测试必须证明入口不存在或稳定返回 `V1_RUNTIME_REMOVED`。
- 历史 V1 数据和审计不能被运行时查询、转换或补写；测试必须证明历史档案可保留但不进入 V2 projection。
- 迁移后的空库和已有数据库 schema 必须能创建 V2 flow，且不存在为 V1 runtime 服务的新表、字段或索引；迁移检查必须覆盖空库和升级库。
- 新业务代码若引用 V1 node enum、V1 sequence、V1 schema 或 V1 repository，仓库静态门禁必须失败，防止切换后重新漂移。

---

## 现有代码结构与写入边界

- V1 lifecycle domain/application/infrastructure：`apps/api/src/modules/lifecycle-control/domain/`、`application/`、`infrastructure/prisma-lifecycle.repository.ts`、`presentation/`。
- V1 node/catalog/event/contract：`apps/api/src/modules/lifecycle-control/domain/lifecycle-nodes.ts`、`node-status.ts`、`event-catalog.ts`、`packages/contracts/catalogs/v1/`、`packages/contracts/schemas/v1/`。
- V1 consumers：`apps/api/src/modules/shipment-registry/infrastructure/prisma-container-operational-view.repository.ts`、旧 lifecycle read services/controllers、`apps/api/src/modules/work-execution/domain/lifecycle-node-codes.ts`、Web lifecycle APIs/components/E2E。
- V2 runtime/contract：`apps/api/src/modules/lifecycle-control/domain/lifecycle-v2-*`、`application/lifecycle-v2.service.ts`、`infrastructure/prisma-lifecycle-v2.repository.ts`、`packages/contracts/catalogs/v2/`、`packages/contracts/schemas/v2/`。
- 历史 V1 资料：`docs/product/domain/*_V1.md`、`packages/contracts/fixtures/v1/`、历史迁移；本计划只改运行入口和当前权威指针，不删除原始历史。
- 当前已提交基线：`4bcf5560`。执行前建立干净 V2 切换 worktree；当前 `worktree-unified-lifecycle-v2` 的未提交 blocker 修复保持原样，不在本计划中直接复用。

### Task 1: 建立 V1 退出清单与唯一运行边界

**Files:**
- Create: `docs/planning/tasks/v1-retirement-v2-only-runtime.md`（本计划执行时转为唯一切换 brief，或将本计划作为唯一 brief 继续维护）
- Modify: `docs/product/domain/CONTAINER_LIFECYCLE_STATE_MACHINE_CONTRACT_V2.md`
- Modify: `docs/planning/tasks/unified-30-lifecycle-v2.md`
- Test: `scripts/check-v2-only-runtime.test.mjs` 或现有仓库检查测试入口

**Interfaces:**
- Consumes: V2 spec、V2 authority contract、当前 V1/V2 consumer inventory。
- Produces: 精确的 V1 runtime removal inventory、V2-only allowed paths、history-only paths、后续业务开发入口和静态拒绝规则。

- [ ] **Step 1: Write failing repository tests**
  - 断言 active runtime 中不存在 V1 lifecycle repository/controller/write service、V1 node sequence consumer 和 V1→V2 conversion入口。
  - 断言 V2 catalog、V2 schema、V2 repository/service 和明确的 history-only目录存在。
  - 断言 `definitionVersion=1` 只能出现在历史/存档/迁移输入路径，不能出现在新的 runtime query/write path。
- [ ] **Step 2: Run the focused repository tests**
  - Run: `node --test scripts/check-v2-only-runtime.test.mjs`
  - Expected: FAIL，输出当前发现的 V1 运行入口和消费者清单。
- [ ] **Step 3: Write the authoritative boundary**
  - 在 V2 authority 中追加“V1 全面退出、历史只读存档、V2 唯一运行面、后续开发入口”章节。
  - 在唯一 task brief 中登记范围外项目：历史数据不删除；不做全量业务闭环；不把当前 blocker 修复混入切换。
- [ ] **Step 4: Implement the static V2-only guard**
  - 只允许 V2 runtime paths 引用 lifecycle state machine；对新增/修改代码中的 V1 enum、V1 sequence、V1 repository、V1 schema runtime import 返回稳定 finding。
  - 历史 fixture、历史文档、迁移 SQL 和存档工具使用显式 allowlist，不把历史存在误报为运行面。
- [ ] **Step 5: Run repository checks**
  - Run: `node --test scripts/check-v2-only-runtime.test.mjs scripts/check-repository.test.mjs`
  - Expected: PASS；输出 V1 history-only allowlist 和 V2-only runtime inventory。
- [ ] **Step 6: Commit**
  - `git add docs/product/domain/CONTAINER_LIFECYCLE_STATE_MACHINE_CONTRACT_V2.md docs/planning/tasks/unified-30-lifecycle-v2.md scripts/check-v2-only-runtime.test.mjs scripts/check-v2-only-runtime.mjs`
  - `git commit -m "docs(lifecycle): define V2-only runtime boundary"`

### Task 2: 移除 V1 lifecycle 写入和状态推进面

**Files:**
- Delete or retire from runtime: `apps/api/src/modules/lifecycle-control/infrastructure/prisma-lifecycle.repository.ts`
- Delete or retire from runtime: V1 apply/initialize/block/record lifecycle services and controllers that write V1 state
- Modify: `apps/api/src/modules/lifecycle-control/lifecycle-control.module.ts`
- Modify: `apps/api/src/app.module.ts` only where V1 providers/routes are registered
- Test: replacement V2 application boundary tests under `apps/api/src/modules/lifecycle-control/application/` and module/route guard tests

**Interfaces:**
- Consumes: Task 1 V2-only guard; V2 `LifecycleV2Service`; V2 `PrismaLifecycleV2Repository`.
- Produces: no V1 lifecycle write provider, no V1 lifecycle write route, and one V2-only write boundary using `initialize(scope, actorId)` and `apply(commandV2)`.

- [ ] **Step 1: Write failing removal tests**
  - Assert Nest module does not register V1 lifecycle write providers/controllers.
  - Assert V2 service accepts only `definitionVersion=2`, typed scope, canonical event ID and V2 command fields.
  - Assert a legacy V1 command/node/event cannot reach a write handler and returns `V1_RUNTIME_REMOVED` or fails at route discovery.
- [ ] **Step 2: Run RED tests**
  - Run: `pnpm --filter @logix/api exec vitest run src/modules/lifecycle-control/application/v2-only-runtime-boundary.test.ts src/modules/lifecycle-control/lifecycle-control.module.test.ts`
  - Expected: FAIL because V1 providers/routes are still registered.
- [ ] **Step 3: Remove V1 runtime registration and writes**
  - Remove V1 lifecycle write providers, route bindings and imports from composition roots.
  - Keep old source files only if required as history tooling, but move them out of runtime imports and mark them history-only; no compatibility wrapper.
  - Make V2 service the only lifecycle write port exported from `lifecycle-control`.
- [ ] **Step 4: Run GREEN tests and typecheck**
  - Run: `pnpm --filter @logix/api exec vitest run src/modules/lifecycle-control/application/v2-only-runtime-boundary.test.ts src/modules/lifecycle-control/lifecycle-control.module.test.ts`
  - Run: `pnpm --filter @logix/api typecheck`
  - Expected: PASS; no V1 runtime registration or write path remains.
- [ ] **Step 5: Commit**
  - `git add apps/api/src/modules/lifecycle-control apps/api/src/app.module.ts`
  - `git commit -m "refactor(lifecycle): remove V1 runtime writes"`

### Task 3: Remove V1 read consumers and route all lifecycle projections to V2

**Files:**
- Modify: `apps/api/src/modules/shipment-registry/infrastructure/prisma-container-operational-view.repository.ts`
- Modify/delete: `apps/api/src/modules/lifecycle-control/application/list-lifecycle-nodes.service.ts`, `list-container-lifecycle-nodes.service.ts`, `list-container-current-nodes.service.ts` and their controllers/ports
- Modify: `apps/api/src/modules/work-execution/domain/lifecycle-node-codes.ts` and node task consumers
- Modify: `apps/web/src/api/lifecycleNodes.ts`, `lifecycleCurrentNodes.ts`, live projections and lifecycle UI consumers
- Test: container/shipment operational view integration tests, V2 projection tests, route/API contract tests

**Interfaces:**
- Consumes: V2 query projection with `definitionVersion=2`, `currentNodeCode` system enum, node instances, orthogonal exceptions and management status.
- Produces: one V2 lifecycle projection contract; no V1 14-node cast, sequence fallback or V1 lifecycle view.

- [ ] **Step 1: Write failing consumer-isolation tests**
  - Insert a V2 container FlowInstance and assert the old operational view cannot return it as a V1 14-node view.
  - Assert lifecycle list/current-node APIs return V2 node/system enums and reject V1 node values.
  - Assert task/readiness consumers use V2 node identity or explicitly return `V2_PROJECTION_REQUIRED`, never map unknown V2 nodes to V1 sequence 14.
- [ ] **Step 2: Run RED tests**
  - Run: `pnpm --filter @logix/api exec vitest run src/modules/shipment-registry/infrastructure/prisma-container-operational-view.repository.integration.test.ts src/modules/lifecycle-control/application/v2-only-runtime-boundary.test.ts`
  - Expected: FAIL because existing operational view and node services still consume V1 projections.
- [ ] **Step 3: Implement V2-only projections**
  - Replace V1 operational view lifecycle fields with a V2 projection or remove lifecycle fields until a V2 projection is available; do not cast V2 enums to V1 types.
  - Route API and Web consumers to the V2 query shape; remove V1 fallback labels and sequence logic.
  - Keep business UI work outside this task unless required to remove a V1 lifecycle dependency; do not build a generic 30-state dashboard.
- [ ] **Step 4: Run GREEN consumer tests**
  - Run: `pnpm --filter @logix/api exec vitest run src/modules/shipment-registry/infrastructure/prisma-container-operational-view.repository.integration.test.ts src/modules/lifecycle-control/application/v2-only-runtime-boundary.test.ts`
  - Run: `pnpm --filter @logix/web typecheck && pnpm --filter @logix/web exec vitest run src/api/lifecycleNodes.test.ts src/api/lifecycleCurrentNodes.test.ts`
  - Expected: PASS; no active consumer reads V1 lifecycle state.
- [ ] **Step 5: Commit**
  - `git add apps/api/src/modules/shipment-registry apps/api/src/modules/lifecycle-control apps/api/src/modules/work-execution apps/web/src/api apps/web/src/data`
  - `git commit -m "refactor(lifecycle): route projections through V2 only"`

### Task 4: Remove V1 contracts, conversion, and compatibility paths from active packages

**Files:**
- Modify/delete runtime exports: `packages/contracts/catalogs/v1/lifecycle-nodes.json`, `packages/contracts/catalogs/v1/canonical-events.json`, V1 lifecycle schemas and generated runtime exports
- Modify: `packages/contracts/package.json`, `scripts/generate-contracts.mjs`, `scripts/validate-contract-schemas.mjs`
- Modify/delete: `scripts/convert-lifecycle-development-samples.mjs`, `scripts/full-chain-sample/lifecycle-sample-conversion.mjs` from runtime/active command paths
- Preserve as history-only: `packages/contracts/fixtures/v1/`, historical migration inputs and source snapshots
- Test: contract generation, schema guard, V2-only export and history-only fixture tests

**Interfaces:**
- Consumes: Task 1 V2-only static guard and Task 3 V2 consumer contract.
- Produces: active package exports only V2 lifecycle contracts; V1 artifacts are not importable by runtime packages and are not accepted as new input.

- [ ] **Step 1: Write failing contract tests**
  - Assert active contracts export V2 node/event/schema types only for lifecycle runtime.
  - Assert V1 lifecycle node/event values are rejected by V2 schemas and no V1 conversion command is exposed in active package scripts.
  - Assert historical V1 fixtures remain readable only by explicit history inspection tests, not by runtime application tests.
- [ ] **Step 2: Run RED contract tests**
  - Run: `pnpm contract:check && pnpm contract:drift && node --test scripts/check-v2-only-runtime.test.mjs`
  - Expected: FAIL while V1 active exports/conversion paths remain.
- [ ] **Step 3: Remove active V1 exports and conversion paths**
  - Delete V1 lifecycle runtime exports and remove V1 from active generated contract registries; do not delete historical files from Git unless they are strictly runtime artifacts.
  - Remove V1→V2 conversion invocation from runtime/test startup paths; keep historical sample conversion only behind an explicit archive/history command that cannot write runtime state.
  - Regenerate V2-only contract outputs.
- [ ] **Step 4: Run GREEN contract gates**
  - Run: `pnpm contract:generate && pnpm contract:check && pnpm contract:drift`
  - Run: `node --test scripts/check-v2-only-runtime.test.mjs scripts/full-chain-sample/lifecycle-sample-conversion.test.mjs`
  - Expected: active contract checks pass; history-only conversion tests pass without creating runtime data.
- [ ] **Step 5: Commit**
  - `git add packages/contracts scripts`
  - `git commit -m "refactor(contracts): retire V1 lifecycle runtime contracts"`

### Task 5: Make database and migration state V2-only without deleting history

**Files:**
- Modify: `database/schema.prisma`
- Create: append-only migration under `database/migrations/` only if a runtime constraint/index must change
- Modify: `database/dictionary/**` generated artifacts
- Test: migration upgrade/integration tests under `apps/api/src/infrastructure/integration/` and lifecycle-control

**Interfaces:**
- Consumes: Task 2 V2-only write model and Task 3 V2-only projections.
- Produces: new runtime writes require V2 scope/definition fields; V1 historical rows cannot be used by runtime; no destructive production data operation.

- [ ] **Step 1: Write failing database tests**
  - Assert a new FlowInstance can only be created through V2 initialization and has `definitionVersion=2`, tenant, scopeType and scopeId.
  - Assert runtime queries ignore historical V1 rows rather than converting or updating them.
  - Assert empty-schema migration and upgrade-schema migration preserve historical rows but expose only V2 runtime paths.
- [ ] **Step 2: Run RED migration tests**
  - Run: `pnpm --filter @logix/api exec vitest run src/modules/lifecycle-control/infrastructure/prisma-lifecycle-v2.repository.integration.test.ts src/modules/lifecycle-control/infrastructure/prisma-lifecycle.repository.integration.test.ts`
  - Expected: RED for any remaining V1 runtime read/write or missing V2-only constraint.
- [ ] **Step 3: Implement append-only V2 runtime constraints**
  - Add only constraints/indexes required to make V2 scope/version ownership explicit.
  - Do not delete historical V1 rows, do not rewrite historical audit, and do not add an automatic conversion job.
  - Regenerate dictionary artifacts from the schema.
- [ ] **Step 4: Run GREEN migration and dictionary checks**
  - Run: `pnpm db:generate && pnpm data-dictionary:generate && pnpm data-dictionary:check`
  - Run: `pnpm --filter @logix/api exec vitest run src/modules/lifecycle-control/infrastructure/prisma-lifecycle-v2.repository.integration.test.ts`
  - Expected: empty/upgrade migration and V2 runtime tests pass; historical V1 records remain untouched and unread by runtime.
- [ ] **Step 5: Commit**
  - `git add database/schema.prisma database/migrations database/dictionary apps/api/src/modules/lifecycle-control`
  - `git commit -m "refactor(database): make lifecycle runtime V2-only"`

### Task 6: Switch repository governance and formal-development entrypoint

**Files:**
- Modify: `docs/planning/tasks/unified-30-lifecycle-v2.md`
- Modify: `docs/product/domain/CONTAINER_LIFECYCLE_STATE_MACHINE_CONTRACT_V2.md`
- Modify: `README.md`, `docs/README.md`, `docs/INDEX.md` only for active development commands and lifecycle entrypoints
- Modify: `scripts/check-v2-only-runtime.mjs` and tests
- Test: repository check, contract check, V2-only smoke test

**Interfaces:**
- Consumes: Tasks 1–5 V2-only runtime, contracts, consumers and migration guarantees.
- Produces: one official development entrypoint: start from V2 scope/flow/event/rule/audit; any new business slice must declare its V2 consumer and must not reference V1.

- [ ] **Step 1: Write failing formal-entry tests**
  - Assert the active brief marks V1 runtime retirement complete only when Tasks 1–5 evidence exists.
  - Assert a sample “new business slice” entry can reference V2 scope/event/read/write contracts and rejects V1 references.
  - Assert the plan distinguishes “V2 unique state machine switched” from later B1–B4 business completion.
- [ ] **Step 2: Run RED governance tests**
  - Run: `pnpm repo:check && node --test scripts/check-v2-only-runtime.test.mjs`
  - Expected: FAIL until active docs and gate evidence identify one V2 entrypoint.
- [ ] **Step 3: Record V1 retirement and formal development start**
  - Write the final boundary: V1 runtime removed; history preserved but not consumed; V2 only for new development; subsequent business slices are separate tasks.
  - Remove active README/route references that instruct developers to use V1 lifecycle APIs or V1 node catalogs.
- [ ] **Step 4: Run GREEN governance gate**
  - Run: `pnpm repo:check && pnpm contract:check && pnpm contract:drift && node --test scripts/check-v2-only-runtime.test.mjs`
  - Expected: PASS; repository points to one V2 lifecycle entrypoint.
- [ ] **Step 5: Commit**
  - `git add docs README.md scripts`
  - `git commit -m "docs(lifecycle): start formal V2-only development"`

### Task 7: Final V2-only switch gate and independent review

**Files:**
- Modify: only files proven necessary by Tasks 1–6
- Test: final V2-only smoke/integration tests and fresh read-only review package

**Interfaces:**
- Consumes: all preceding V2-only boundaries.
- Produces: evidence that the project can proceed with formal business development on V2 alone; no claim that all B1–B4 business outcomes are complete.

- [ ] **Step 1: Run V2-only smoke checks**
  - Run: `pnpm repo:check && pnpm contract:check && pnpm contract:drift && pnpm db:generate`
  - Run serially: API V2 unit tests, V2 lifecycle PostgreSQL integration tests, V2 projection isolation tests, Web typecheck and affected tests, production build.
  - Expected: all V2-only checks pass; known unrelated E2E/resource failures remain separately recorded if reproduced.
- [ ] **Step 2: Run the V1 absence scan**
  - Run: `node --test scripts/check-v2-only-runtime.test.mjs`
  - Expected: no active V1 runtime import, route, write, read, conversion or fallback remains.
- [ ] **Step 3: Independent review**
  - Fresh read-only review must inspect Tasks 1–6 and verify the Review Focus cases: V2 not cast into V1, V1 write removal, history-only behavior, migration safety, and static drift guard.
  - `writes` must be `none`; findings are limited to switch safety, compatibility, data integrity and release risk.
- [ ] **Step 4: Close or disposition findings**
  - Blockers require RED→GREEN regression fixes within this plan.
  - Later business completeness, cost model, 14-scenario automation and production policy are deferred to new V2 business slices, not expanded into this switch task.
- [ ] **Step 5: Commit final switch evidence**
  - `git add` only final plan/brief/evidence changes.
  - `git commit -m "refactor(lifecycle): switch project to V2-only runtime"`

## Completion Definition

This plan is complete when:

- No V1 lifecycle write, read, route, conversion, compatibility fallback or runtime import remains.
- V1 history remains immutable and is not consumed by runtime.
- New lifecycle flows/events/queries use V2 only.
- Old consumers either use a V2 projection or are explicitly disabled with a stable boundary error.
- Empty/upgrade migration checks pass without deleting or rewriting history.
- Static repository guard prevents V1 runtime drift.
- Fresh independent review has no unresolved switch-blocking finding.
- The project is explicitly ready to start the next formal V2 business slice.

This does **not** claim that all 30 nodes have complete business consumers or that B1–B4 are complete.
