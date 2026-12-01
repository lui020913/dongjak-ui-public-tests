# Facility freshness: official snapshot safety (2026-12-01)
- Replace in-place page updates with staging and one atomic D1 publish batch. Existing API reads the same published table.
- Reject short pages, changed totals, missing/duplicate license IDs, malformed count metadata. Preserve last known data on failure.
- Deploy order: apply 0002 migration to the dedicated D1, verify staging schema, deploy Worker, manually verify four sources and published counts. Do not deploy Worker before migration.
- OSM closed-place resurrection and additional categories remain separate work. Absence from a search feed is not proof of closure; no blanket suppression. Naver single live lookup passed; no bulk harvest or persisted Naver results.
