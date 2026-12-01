# Dongjak facility freshness — 2026-12-01

## Observed
- Existing Seoul D1 source list covers only pharmacy, animal pharmacy, restaurants and rest restaurants. Scheduled worker exists; live success and complete coverage not confirmed.
- OSM feeds and search can reintroduce differently named legacy POIs. Old-name example: 신천지약국 at 만양로 86.
- Current name 찬솔약국, address and phone 02-815-8868 are corroborated by HIRA/NMC-derived public listing (2026-11-30整理) and another independent public directory. Legal change/closure date not established.
- https://heyzip.kr/pharmacy/JDQ4MTg4MSM1MSMkMSMkMCMkMDMkNTgxOTYxIzIxIyQxIyQ5IyQ5MiQyNjEyMjIjNjEjJDEjJDQjJDgz
- https://aroundpharm.com/kr/pharmacy/19784
- https://data.dongjak.go.kr/openinf/sheetview.jsp?infId=OA-16329

## Follow-up validation
- Official full district licensing data, HIRA hospital/pharmacy, E-Gen, licensed commercial and public facility datasets: check row counts, sync timestamps, missing coordinates and deletion status by category before publishing.
- Retain explicit closed-record tombstones in the server-side registry to prevent stale OSM/vector/search resurrection; do not infer closure from a missing record or proximity.
- Unify canonical IDs across map, search, details, recent places, favorites and AI; audit vector-tile labels and independent search pipelines.
- Naver and Kakao direct pages were inaccessible to this session. Manual verification links: https://map.naver.com/p/search/찬솔약국%20동작구 and https://map.kakao.com/?q=찬솔약국%20동작구 . Do not scrape or store commercial search API results without explicit permission. Obtain appropriate access/terms before automated comparisons.
- No device-side polling or changes to map streaming/rendering. Preview and regression checks before production.
