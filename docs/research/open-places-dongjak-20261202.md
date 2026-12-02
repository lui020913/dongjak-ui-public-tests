# Dongjak open places research snapshot — 2026-12-02

Research only. No production database mutations or app deployment.

## Verified extraction
- Successful workflow: https://github.com/lui020913/dongjak-ui-public-tests/actions/runs/46827843337
- Archive: https://github.com/lui020913/dongjak-ui-public-tests/actions/runs/46827843337/artifacts/15578790790
- Archive size: 596810 bytes; expires 2027-03-02 06:50:48 UTC.
- Archive SHA-256: c0ad34b357d4d8992181e87107a327610a098279da779a6548d8934721136973
- Workflow source commit: 8425bdaa209f2f3ca6f9c77042d71caa132d80c2
- Source bbox: 126.900,37.473,126.989,37.521; existing generalized Dongjak polygon, SIG_CD 11590.
- Raw extraction SHA-256: 5b93c377556d0f633e8528eeb73b1ceb53e66bbd8fae8cfb8b085e334ed709a8
- Raw bbox 10070; 3008 in boundary; 2723 address, 2251 phone, 1058 website.
- 199 records with Foursquare provenance. Not the independent Foursquare dataset.
- Archive contains JSONL, review statuses, summary, publisher attribution and license copies, SHA-256 manifest. No protected D1 source records or IDs.

## Registry comparison
Official rows: 4275. Unique candidates: 154; same-phone review: 93; nearby review: 626; no matching official candidate: 551; unmapped category: 1584. Phone fill candidates: 49; website fill candidates: 27. These are not approved matches or additions. Official cafe and restaurant sources were not freshly successful. Keep authoritative names/coordinates unchanged pending independent review.

## Reproduction and retention
Workflow: .github/workflows/open-places-dongjak-research.yml. Re-download must match pinned raw extraction hash before archiving. Archive is time-limited, not permanent storage; download a local copy before expiry. No bulk commercial API import. Do not infer business closure from missing results. No automatic map import.
