# Explicit closure evidence (initial viewport layer)
- Licensed closure means an explicit 폐업 status, never a missing entry or a search miss.
- Published closed evidence is refreshed atomically with active licensing rows. No phone/website retained in closure tables.
- Pages exposes optional bbox+category evidence only when source sync succeeded within 72 hours and result not truncated. Older schema or errors preserve the existing map.
- OSM fallback suppression requires exact original name, category, road address and distance <= 15m. Current active matching identity vetoes suppression; incomplete official category also vetoes suppression.
- Scope: general facilities viewport overlay only. Independent vector labels, global search, safety POIs and other categories are not migrated yet. No claim that all closed businesses are removed.
- Migration 0002 has not been deployed; apply its updated schema before Worker. Verify live source row counts and closure counts before activating production.
- NAVER remains individual lookup only; no provider data stored.
