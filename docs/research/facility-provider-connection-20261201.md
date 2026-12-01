# Interactive provider connection (2026-12-01)
New Naver Search applications have moved to NAVER API HUB since 2026-07-31. Existing legacy credentials expire after 2027-06-30.
- Naver Cloud console: https://console.ncloud.com/ → Application Services → NAVER API HUB → Application → Search API → authentication. Use environment variables NAVER_HUB_CLIENT_ID and NAVER_HUB_CLIENT_SECRET (new) or NAVER_CLIENT_ID and NAVER_CLIENT_SECRET (legacy).
- Kakao Developers: https://developers.kakao.com/ → My applications → existing app → app keys (REST API key) and Kakao Map activation. Use KAKAO_LOCAL_REST_API_KEY.
- Keep credentials in a local secret manager or untracked local environment; do not paste into chat, commits, issue text or shell command history.
- From app/, run interactively: node scripts/facility-provider-lookup.mjs naver "동작구 찬솔약국" ; then node scripts/facility-provider-lookup.mjs kakao "동작구 찬솔약국".
- This displays each provider's independent live search results, for manual inspection only; no automated matching, bulk queries, app integration, result export, DB writes, persistent cache, or CI result logs. A no-result is not proof of closure.
- Automated verification/derived database enrichment requires separately confirmed provider permission. No network requests are made by tests.
- API references: https://api.ncloud-docs.com/docs/naver-api-hub-search-local ; https://api.ncloud-docs.com/docs/naver-api-hub-overview ; https://developers.kakao.com/docs/ko/kakaomap/rest-api
- Terms: https://developers.naver.com/products/terms/ ; https://devtalk.kakao.com/t/faq-api/125610/1
