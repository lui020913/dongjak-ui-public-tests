# Runtime entrypoint and stylesheet audit — 2026-12-02

## Baseline

- Source snapshot: `f6264132336a1115fd615b9581a44f38d0b4d35e` (PR #747 branch).
- The uploaded Git archive contains 2,105 tracked files.
- `app/index.html` initially linked 70 stylesheets: 69 local source stylesheets and one external Pretendard stylesheet.
- The same HTML declared 61 module-script entrypoints. Static traversal found 322 reachable local JavaScript modules.
- Those JavaScript modules own 85 ordinary local CSS imports plus three Vite query imports (`?raw` / `?inline`). The three query imports are intentional Vite resource imports, not missing files.
- Across the 151 unique active CSS source files discovered from the HTML and JavaScript import graph, the static parser found 9,450 leaf rules and 33 exact duplicate rule groups (34 extra occurrences). These are candidates for scoped review, not automatic deletion: a later identical rule can intentionally restore a declaration after intervening cascade changes.
- Largest reachable JavaScript files include `src/completed-apartment-display-edits.mjs` (~725 KB), `src/main.js` (~309 KB), and `src/transport-map.js` (~208 KB). These require behavior and import-boundary analysis before splitting.

## Implemented in this batch

- Kept the five platform-specific first-paint stylesheets as direct HTML links. Existing PC and Android platform stripping behavior is unchanged.
- Kept the external Pretendard stylesheet and `local-font.css` as direct links at their original cascade boundaries.
- Grouped the other 63 local HTML-linked stylesheets into three Vite CSS aggregates, preserving their original order and the two font boundaries.
- Reduced HTML stylesheet link elements from 70 to 10 (including the external font); this is a reduction of 60 link elements. The three aggregates still include all 63 original CSS sources; this is request/entrypoint consolidation, not deletion of CSS declarations.
- Added `runtime-style-manifest.json` as the ordered source manifest and `data-runtime-stylesheets` attributes for traceability.
- Updated the stylesheet-entrypoint regression tests to resolve the manifest, check exact import order, retain toolbar first-paint coverage, and ensure an HTML-linked stylesheet is not also imported from JavaScript.
- Updated tests that previously required a specific individual `<link href>` to assert that the same stylesheet remains in the effective ordered runtime manifest.
- Replaced a stale regression expectation that required duplicated inline expandable-sheet lists with an assertion for the current single `EXPANDABLE_SHEETS` registry shared by drag and release phases.
- Removed `dj854-weather-sheet` from that registry: its actual owner marks it `data-dj-fixed-size="true"`, it is intentionally absent from the floating-sheet gesture registry, and its existing test forbids header expansion. The prior set entry was dead and contradicted the fixed-size weather-card contract.

## Explicitly not changed yet

- The 61 JavaScript module entrypoints remain separate. They are intentionally not collapsed into one static bundle in this batch because their shared dependency graph includes the large map/runtime modules; without a production build and browser measurement, forcing them into one entry could create a large blocking bundle or change module side-effect order.
- No historical CSS or JavaScript implementation was deleted. File age or a duplicate selector alone does not prove that its behavior is obsolete.
- The 33 exact CSS duplicate groups remain review candidates. Deletion requires checking intervening rules, selector overlap, media/layer scope, and computed styles.
- No device-level visual QA or Vite production build is claimed. Dependency installation could not complete in this isolated environment because the npm registry package was not available in cache and the install request timed out.

## Verification

- 54 targeted Node regression tests passed, including platform split, CSS entrypoint parity, font boundary order, toolbar first paint, and the existing UI/feature contracts touched by the manifest transition.
- The complete Node test suite reported 2,725 passed, 13 skipped, and one test file unable to load because `@mapbox/vector-tile` was absent from this isolated environment. The dependency is present in the application lockfile as a MapLibre transitive dependency; `npm ci` could not complete here because the registry fetch timed out.
- Static manifest verification confirms all 69 original local stylesheet sources remain represented exactly once and in the original order.
- Vite production build and real-device visual QA remain unverified; they are required before merge/deployment.
