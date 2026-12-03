# Unified 30-Node Lifecycle V2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the current 14-node lifecycle runtime with one definitionVersion=2 model containing 27 numbered nodes plus 3 management-terminal nodes, while adding configurable rule samples, scope-aware flows, explicit transitions, and test-sample conversion.

**Architecture:** Keep one lifecycle catalog, one `currentNodeCode`, and one explicit transition graph. Flow instances gain an explicit business scope so Shipment/plan, Container, and applicable cargo/order scopes share the same node vocabulary without duplicating facts. Rule content is versioned configuration; code owns evaluation, authorization, transactions, audit, and result contracts. Existing v1 values remain only as immutable conversion inputs and historical audit references; new runtime samples use v2.

**Tech Stack:** TypeScript, JSON Schema, generated TypeScript contracts, NestJS API, Prisma/PostgreSQL, Vitest, Node test runner, pnpm.

**Spec:** `docs/superpowers/specs/2026-11-17-unified-30-lifecycle-nodes-design.md`

## Global Constraints

- The final runtime definition is `definitionVersion=2` with exactly 30 nodes: 27 numbered nodes plus `SETTLEMENT_COST_RECON`, `REVIEW_EXCEPTION`, and `ARCHIVE_CLOSURE`.
- There is one catalog, one `currentNodeCode`, and one explicit state graph; do not add `detailedNodeCode` or a parallel lifecycle state machine.
- `s7a` and `s10b` are catalog nodes represented orthogonally through node instances/exception cases/blocks; they do not replace the main current node.
- `s1a`, `s1b`, and `s2a` are independently applicable parallel milestones; `s2` requires facts, not string sequence, to prove stuffing completion.
- `s8` is an aggregated can-pick-up result; actual appointment, truck, and gate-out facts belong to `s9`.
- `s4` is released/awaiting sailing; only accepted ATD/departure facts enter `s5`.
- `s5a` and `s5b` are optional current nodes selected by route/mode applicability.
- `s13a` is optional cargo/order/inventory reverse flow and does not automatically block `s9a`.
- After reliable empty-return evidence at `s9a`, the transport track is complete; settlement, review, and archive are independent management work.
- Production rules must be editable, versioned, publishable, auditable, and rollback-capable; rule content must not be hard-coded in controllers or state transitions.
- Excel files, fixtures, imports, and demos are development test samples; sample gaps block only dependent actions/assertions, never unrelated development.
- Do not perform production data deletion, production migration, deployment, or external-system changes in this plan.

## Review Focus

- A v1 sample with no evidence for `s0`-`s3` must convert to explicit unknown/pending review, not fabricated completion — pinned by the sample-conversion tests in Task 6.
- A Hold or shortage must leave the main current node stable while exposing an actionable orthogonal exception — pinned by Task 3 transition tests and Task 5 application tests.
- Parallel milestones must coexist without violating the single main-current-node projection — pinned by Task 3 node-instance tests.
- A rule sample with missing fields, conflicting facts, or no matching country rule must return structured `UNKNOWN`/gap output and not crash or silently pass — pinned by Task 4 rule tests.
- A management track must not delay the transport completion projection after `s9a` — pinned by Task 3 and Task 5 projection tests.

---

### Task 1: Establish the v2 authority and catalog

**Files:**

- Modify: `docs/product/domain/CONTAINER_LIFECYCLE_STATE_MACHINE_CONTRACT_V1.md` or create the repository’s existing v2 authority document alongside it.
- Modify: `packages/contracts/catalogs/v1/lifecycle-nodes.json` or create the versioned v2 catalog path selected by the existing generator.
- Modify: `packages/contracts/catalogs/v1/canonical-events.json` only for confirmed event metadata additions; preserve event facts and add v2 targets rather than deleting historical definitions.
- Test: contract/catalog validation tests near `scripts/validate-contract-schemas.mjs` and `apps/api/src/modules/lifecycle-control/domain/`.

**Interfaces:**

- Consumes: the approved thin design and current v1 catalog/event catalog.
- Produces: one authoritative v2 node catalog with `nodeCode`, `systemEnum`, name, type, process/stage, applicability, completion mode, scope applicability, and explicit transition metadata; the exact 30-node count is machine-checked.

- [ ] **Step 1: Add failing catalog tests**
  - Assert exactly 27 numbered nodes plus the 3 management terminal codes.
  - Assert unique `nodeCode` and unique `systemEnum`.
  - Assert `s0a`, `s5a`, `s5b`, `s10c` exist.
  - Assert exception nodes are marked orthogonal and management nodes are marked management-track.
  - Assert no v1 coarse node value is accepted by the v2 current-node enum.
- [ ] **Step 2: Run the focused tests and record the expected failures**
  - Run: `pnpm exec vitest run apps/api/src/modules/lifecycle-control/domain --reporter=verbose`.
  - Expected: the new v2 assertions fail against the 14-node catalog.
- [ ] **Step 3: Implement the versioned v2 catalog and authority metadata**
  - Keep v1 files as conversion inputs; make the generator consume the explicit v2 authority for v2 contracts.
  - Define the recommended enums from the approved design, including `S0A_CARGO_READY`, `S5A_TRANSSHIPMENT`, `S5B_RAIL_HANDOVER`, and `S10C_CONTAINER_EMPTY_CONFIRMED`.
  - Define explicit graph edges and applicability metadata instead of deriving transitions from numeric sequence.
- [ ] **Step 4: Generate contracts and run focused checks**
  - Run: `pnpm contract:generate && pnpm contract:check && pnpm contract:drift`.
  - Expected: generated v2 types/catalogs are current and schema validation passes.
- [ ] **Step 5: Run the focused tests again**
  - Run the same Vitest command.
  - Expected: catalog count, uniqueness, and metadata tests pass.

### Task 2: Add definitionVersion=2 and scope-aware flow contracts

**Files:**

- Modify: `packages/contracts/schemas/v1/lifecycle-state-machine.schema.json` or add the existing versioned v2 schema location.
- Modify: `packages/contracts/schemas/v1/common.schema.json` and generated contract outputs.
- Modify: `database/schema.prisma` (`FlowInstance`, `NodeInstance`, related event/fact scope fields).
- Create: an append-only migration under `database/migrations/`.
- Test: lifecycle schema fixtures and Prisma/API lifecycle repository tests.

**Interfaces:**

- Consumes: Task 1’s v2 catalog and the existing typed event/fact model.
- Produces: `definitionVersion: 2`, a scope union such as `shipment`, `container`, `replenishment_order`, `cargo`, and `inventory` where each scope has a typed ID; one main current node plus multiple node instances for parallel/orthogonal nodes.

- [ ] **Step 1: Add failing schema and persistence tests**
  - Assert v2 flow instances require `scopeType`/`scopeId` and accept the 30-node enum.
  - Assert `currentNodeCode` remains singular.
  - Assert multiple active applicable node instances are possible for `s1a`/`s1b`/`s2a`, while only one main-node projection is current.
  - Assert v1 fixtures remain readable as conversion inputs but cannot be used to create a v2 flow without conversion metadata.
- [ ] **Step 2: Run focused schema/repository tests to verify failure**
  - Run: `pnpm exec vitest run apps/api/src/modules/lifecycle-control/application/initialize-container-flow.service.test.ts apps/api/src/modules/lifecycle-control/infrastructure/prisma-lifecycle.repository.test.ts`.
- [ ] **Step 3: Implement the v2 contract and append-only migration**
  - Add definition version and typed scope fields without deleting historical columns.
  - Preserve historical v1 definition/value snapshots for conversion/audit.
  - Keep migration reversible and do not insert production data.
- [ ] **Step 4: Regenerate and verify contract/database artifacts**
  - Run: `pnpm contract:generate && pnpm contract:check && pnpm db:generate`.
  - Run the focused Vitest tests.
  - Expected: v2 scope validation and repository persistence tests pass.

### Task 3: Replace numeric sequencing with explicit v2 transitions

**Files:**

- Modify: `apps/api/src/modules/lifecycle-control/domain/node-status.ts`.
- Modify: `apps/api/src/modules/lifecycle-control/domain/node-applicability.ts` and `node-event-application.ts`.
- Modify: `apps/api/src/modules/lifecycle-control/application/apply-lifecycle-event.service.ts` and initialization services.
- Test: adjacent lifecycle-control domain/application tests.

**Interfaces:**

- Consumes: v2 catalog, v2 scope flow, and existing block/applicability abstractions.
- Produces: `canTransitionV2(input): TransitionDecision`, `mainNodeForProjection(nodeCode)`, `isOrthogonalNode(nodeCode)`, and explicit parallel/optional/management-track evaluation.

- [ ] **Step 1: Write failing transition tests**
  - Test the approved main path `s0 → s0a → s1 → s2 → s3 → s4 → s5 → s6 → s7 → s8 → s9 → s10 → s10a → s10c → s11 → s12 → s13 → s9a`.
  - Test `s1a/s1b/s2a` parallel activation and fact-gated `s2` completion.
  - Test `s7a` and `s10b` do not replace `currentNodeCode`.
  - Test `s5a/s5b` route applicability and return to the same in-transit main projection without a forbidden main-node re-entry.
  - Test management track starts after `s9a` without delaying transport completion.
- [ ] **Step 2: Run focused tests and verify the old numeric implementation fails**
  - Run: `pnpm exec vitest run apps/api/src/modules/lifecycle-control/domain/node-applicability.test.ts apps/api/src/modules/lifecycle-control/application/apply-lifecycle-event.service.test.ts`.
- [ ] **Step 3: Implement explicit transition evaluation**
  - Remove runtime dependence on hard-coded numeric next-node behavior for v2.
  - Keep sequence only as a display sort.
  - Use node instances and applicability decisions for parallel milestones; use blocks/exception cases for orthogonal exceptions.
- [ ] **Step 4: Run focused tests and API typecheck**
  - Run: `pnpm exec vitest run apps/api/src/modules/lifecycle-control/domain apps/api/src/modules/lifecycle-control/application`.
  - Run: `pnpm --filter @logix/api typecheck`.
  - Expected: all v2 transition tests pass and typecheck is clean.

### Task 4: Build the configurable rule sample and execution boundary

**Files:**

- Extend existing rule patterns in `database/schema.prisma` near `ComplianceRule`/`ComplianceRuleVersion`, or create a focused rule-set model and migration.
- Create/modify: `apps/api/src/modules/rule-management/` following the existing compliance-management module pattern.
- Create: rule fixture and replay files under `packages/contracts/fixtures/v2/` or the established test-fixture location.
- Test: rule domain, publish, evaluation, and replay tests.

**Interfaces:**

- Consumes: v2 node/system enum catalog and development Excel-derived samples.
- Produces: versioned rule set/config, draft/validate/publish/retire/rollback operations, `evaluateRuleSet(input): RuleEvaluationResult`, and explicit `PASS|WARN|BLOCK|UNKNOWN` with gaps, conflicts, evidence references, matched rule versions, and recommended actions.

- [ ] **Step 1: Write failing rule tests**
  - Cover four-dimensional projection inputs, exception escalation, 14 misalignment scenarios, country matrix, risk tier, cutoff validation, dialect translation, cost countdown, and dashboard metric definitions as fixture categories.
  - Assert missing/conflicting/unknown data returns `UNKNOWN` and structured gaps.
  - Assert published rule versions are immutable and evaluation records the version/hash.
  - Assert rule output cannot directly mutate lifecycle state without the v2 state-machine guard.
- [ ] **Step 2: Run rule tests to verify the missing capability**
  - Run: `pnpm exec vitest run apps/api/src/modules/rule-management apps/api/src/modules/compliance-management`.
- [ ] **Step 3: Implement rule-set persistence and application services**
  - Reuse existing compliance-rule publish/immutability conventions where they fit.
  - Keep rule conditions/thresholds/labels/actions in configuration JSON or normalized tables; do not add country-specific `if/else` to controllers or transitions.
  - Add audit, effective dates, scope, precedence, simulation, replay, and rollback semantics.
- [ ] **Step 4: Implement rule sample fixtures and replay**
  - Convert workbook rows into version-controlled fixtures, preserving source row/cell references and deliberately retaining malformed samples for negative tests.
  - Add rule-result feedback suitable for API and workbench display.
- [ ] **Step 5: Run focused rule verification**
  - Run: `pnpm exec vitest run apps/api/src/modules/rule-management apps/api/src/modules/compliance-management`.
  - Expected: rule lifecycle, sample replay, UNKNOWN/gap, versioning, and state-machine boundary tests pass.

### Task 5: Align canonical events, audit, and projections with v2

**Files:**

- Modify: `packages/contracts/catalogs/v1/canonical-events.json` or the v2 event catalog source.
- Modify: `packages/contracts/schemas/v1/canonical-event-envelope*.schema.json` and generated outputs.
- Modify: `apps/api/src/modules/lifecycle-control/domain/event-catalog.ts`, `lifecycle-nodes.ts`, and event application services.
- Modify: Prisma event/application models only where Task 2 did not cover them.
- Test: canonical event, node projection, audit/idempotency, and event replay tests.

**Interfaces:**

- Consumes: v2 node catalog, explicit transitions, scope model, and rule evaluation results.
- Produces: event-to-node completion mapping, v2 audit records, stable error codes, idempotent replay, and one query projection exposing current main node plus parallel/orthogonal/management statuses.

- [ ] **Step 1: Write failing event mapping tests**
  - Pin `cargo_ready → s0a`, `empty_picked_up → s1b`, `stuffed → s2`, actual departure → `s5`, `transit_departed → s5a`, `rail_handover → s5b`, `arrived → s6`, customs filing → `s7`, hold/inspection as orthogonal `s7a`, `gate_out → s9`, `unloaded → s10a`, `unstuffed → s10c`, and reliable returned-empty → `s9a`.
  - Add new event codes where existing events cannot express `s0/s1/s1a/s2a/s3/s4/s8/s11/s11a/s12/s13/s13a`; do not overload unrelated import or departure events.
  - Test idempotency, version conflict, malformed scope, and unknown source facts.
- [ ] **Step 2: Run focused event tests and verify failures**
  - Run: `pnpm exec vitest run apps/api/src/modules/lifecycle-control/domain/lifecycle-nodes.test.ts apps/api/src/modules/lifecycle-control/application/apply-lifecycle-event.service.test.ts`.
- [ ] **Step 3: Implement event catalog and v2 application**
  - Keep fact semantics stable; add explicit target-node completion eligibility and source-domain requirements.
  - Persist rule/guard snapshots, before/after state, scope, idempotency key, and rejection reason in append-only audit.
- [ ] **Step 4: Run event, projection, and contract verification**
  - Run: `pnpm contract:generate && pnpm contract:check && pnpm contract:drift`.
  - Run: `pnpm exec vitest run apps/api/src/modules/lifecycle-control`.

### Task 6: Convert all development samples to v2

**Files:**

- Create/modify: the established full-chain/sample compiler and fixture conversion scripts under `scripts/full-chain-sample/` and `scripts/compile-full-chain-sample.mjs`.
- Create: v1-to-v2 sample conversion manifest/fixture outputs under `.tmp` or the repository’s version-controlled fixture location, according to existing sample rules.
- Test: sample conversion, missing-node feedback, idempotency, rollback, and reconciliation tests.

**Interfaces:**

- Consumes: v1 fixtures/events and the v2 catalog/event/rule contracts.
- Produces: one conversion manifest per sample, v2 flow/node/event fixtures, explicit `unknown/pending_review` gaps, and reconciliation output; never writes production data.

- [ ] **Step 1: Write failing conversion tests**
  - Cover already-departed samples missing `s0`-`s3`, partial unload, Hold, transshipment, rail, return, and management-track samples.
  - Assert no inferred completion from a coarse old node alone.
  - Assert repeated conversion is idempotent and failed conversion leaves no partial output.
  - Assert sample quality errors are reported without preventing unrelated valid sample conversion.
- [ ] **Step 2: Run focused sample tests and verify failure**
  - Run: `pnpm test:full-chain-sample` plus the new conversion test file.
- [ ] **Step 3: Implement conversion and manifest generation**
  - Preserve original v1 node/event/audit values in source metadata.
  - Map only evidence-supported facts to v2; emit structured gaps for unknown/pending review.
  - Add dry-run, deterministic hashes, rollback cleanup, and per-sample reconciliation.
- [ ] **Step 4: Run sample conversion verification**
  - Run: `pnpm test:full-chain-sample` and the focused conversion tests.
  - Expected: all development samples convert deterministically; invalid samples produce feedback, not silent success.

### Task 7: Deliver the first vertical v2 slice and rule-aware workbench projection

**Files:**

- Modify the existing shipment/container operational query and lifecycle-control projections.
- Modify the existing work-execution task/readiness services that consume lifecycle nodes.
- Modify the relevant `apps/web/src/**` workbench view only after its brief declares the required UI structure and viewport evidence.
- Test: API contract/E2E tests for `s0 → s0a`, rule gaps, and v2 projection.

**Interfaces:**

- Consumes: v2 lifecycle projection, rule evaluation result, sample fixtures, and existing workbench shell.
- Produces: a demonstrable scope-aware `s0 → s0a` flow where the user sees priority, facts, gaps, allowed action, receipt, handoff, and recovery; missing sample facts are visible as feedback rather than a global development blocker.

- [ ] **Step 1: Write failing API/E2E tests**
  - Assert valid `s0 → s0a` completion with evidence.
  - Assert missing cargo readiness evidence returns an actionable gap and does not claim completion.
  - Assert rule `UNKNOWN` appears in the workbench/API result without inventing a block or pass.
  - Assert v2 current node, parallel node instances, exceptions, and management-track status are exposed consistently.
- [ ] **Step 2: Run focused API/E2E tests and verify failure**
  - Run: `pnpm --filter @logix/api test -- lifecycle-control` and the relevant web E2E command.
- [ ] **Step 3: Implement the thin vertical slice**
  - Reuse the existing workbench shell; do not build a generic 30-state dashboard or duplicate lifecycle UI.
  - Keep server-side authorization, facts, rule results, and state transitions authoritative.
- [ ] **Step 4: Run focused checks**
  - Run API test/typecheck, relevant web test/E2E, and `pnpm contract:drift`.

### Task 8: Integrate, review, and run final gates

**Files:**

- Modify only files proven necessary by Tasks 1–7.
- Test: repository and full risk-level gates.

- [ ] **Step 1: Review the complete diff against the thin design and this plan**
  - Confirm no second current-state field, no second state machine, no hard-coded production rules, no production data mutation, and no unrelated worktree files staged.
- [ ] **Step 2: Run focused and complete verification**
  - Run: `pnpm repo:check`, `pnpm contract:check`, `pnpm contract:drift`, `pnpm db:generate`, affected lint/typecheck/tests, then the required final `pnpm validate` for this high-risk contract/state-machine change.
  - If an environment prerequisite blocks a command, report the exact command/output and continue every independent check.
- [ ] **Step 3: Arrange independent technical review**
  - Use a fresh read-only review after all implementation slices and before any merge/PR claim.
- [ ] **Step 4: Record actual verification and remaining risks**
  - Report passed, failed, not-run, sample-only, and production-deferred checks separately.
