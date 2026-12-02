# Repository patch replacement rule

This repository's current, approved UI/UX specification is the source of truth. A newer patch that fully supersedes an older patch **must remove the superseded implementation in the same change**, not stack additional CSS or JavaScript overrides above it.

## Required before merging any replacement patch

1. Identify the exact superseded scope: CSS selectors, import sites, JS initializers/listeners, component implementations, state handlers, build-time injection scripts, feature flags, release workflows and tests. An older filename or version number alone is **not** proof that all of its functionality is obsolete.
2. Map each old behavior to its replacement. Keep any old functionality that the replacement does not cover; extract shared code into one maintained implementation if necessary.
3. Delete the now-redundant code, files and imports as part of the new PR. Do not leave the old implementation mounted behind later `!important` rules, giant repeated ID selectors, shadow UI controllers, or duplicate handlers.
4. Update or remove obsolete regression tests and snapshots to assert the **current approved design**, not preserve outdated UI. Do not modify a test merely to make an unintended visual regression pass.
5. Remove outdated build/release patch injection, selectors and switches that could reapply superseded styles. Historical release notes may remain as documentation, but must not execute or be loaded at runtime.
6. Run existing CI plus targeted phone UI checks for tab transitions, sheet collapse/expand, transport arrival visibility, line badges, start/end/favorite actions, light/dark theme, and mobile toolbar. Use the owner-selected release mode: direct Production skips unregistered Preview; protected preview mode retains its checks.
7. In the PR body include `Replaces:`, `Removed:`, `Preserved:`, `Tests:`, and `Preview:` (or explicitly skipped by owner). Explicitly mark remaining partially migrated legacy functionality.

## Current design guardrails

- Mobile first; one canonical owner for tab transition state and one for each bottom sheet. No map flash, double animation, hidden arrival rows, or competing screen-state controllers.
- Liquid Glass treatment on UI elements must follow the most recent user-approved design. Do not revert to older flat-button styling or retain styling tests that enforce superseded designs.
- Subway line badges must not gain extra borders/rings without an explicit design requirement; start/end and favorite actions must keep their approved iconography and size.
- Station data, real-time subway quota/fallback, and rail map geometry are functional layers. Do not remove their logic when only a visual patch is superseded.
- Do not blanket-delete versioned modules; delete **only proven replaced code** after dependency and runtime checks.

For detailed migration requirements, see `docs/PATCH_REPLACEMENT_POLICY.md`.


# Permanent owner requirement — 2026-12-02 (project 이-작)

Applies to **every future change**, including UI, visual design, geometry, map POI rendering, data, gestures, motion, API, state, caching, build and release. Extend the canonical owner; do not append a second implementation or create objects and hide them afterward. This rule is mandatory even for small patches and hotfixes.

- Before editing, identify the current effective owner and all runtime import, mount, selector, state, lifecycle and build-injection paths. Use the ownership ledger in docs/architecture/ownership.json; mark unverified ownership honestly.
- Declare canonical design tokens, component variants, layout/visibility rules, input/motion and lifecycle within the owning module. Reuse existing tokens and components; edit the original effective declarations, not another late override. No new version-numbered runtime CSS/JS patch files.
- One stable entity identity before rendering; one renderer per feature/category responsibility, one state owner per surface, one event subscription per responsibility, one scheduler/cache owner per resource. Multiple data sources and necessary GPU layers are valid; competing controllers and duplicate visible entities are not.
- When migrating, replace/remove old listeners, DOM creation, timers, selectors and injection paths in the same change. Do not delete a working fallback without proving coverage. Preserve latest approved design, UI behavior, data provenance, layer priorities, security and rollback.
- Every change must demonstrate affected user-visible behavior, not merely string matches or counts. Measure resource changes where feasible. The architecture delta guard rejects new versioned patch modules; existing debt is inventoried and migrated rather than silently waived.
- Do not introduce a new general-purpose manager merely to wrap an old manager. A new owner requires an explicit ownership transfer, removal of the superseded runtime path and a reviewable test.
- Release: owner-selected direct Production mode skips unregistered Preview. Keep protected build/identity/rollback gates and do not repeat successful identical checks. Never claim device QA, performance improvements or rollout completion without evidence.

The user's instruction is persistent: this is a repository-level invariant, not a per-chat preference. See docs/architecture/ownership.json and docs/PATCH_REPLACEMENT_POLICY.md. Apply the current rule when older instructions conflict.
