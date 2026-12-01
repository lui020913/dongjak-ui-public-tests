# Naver / Kakao facility source verification preflight

- Existing Kakao OAuth integration is not evidence that Local API scope is enabled.
- Current repository does not contain Naver local search or Kakao Local integrations.
- Run Facility provider credential preflight in Actions. It checks known secret names in each protected environment and reads Cloudflare Pages binding metadata only. It never emits key values or raw provider responses and never deploys.
- Cloudflare project: dongjak-walk-safety-preview. Existing preview and production environment protections remain intact. A protected environment may require its usual approval.
- Missing under known names does not prove no credentials exist. Confirm other names in the dashboard. Never paste keys into issues or chat; set server-side secrets in the deployment dashboard.
- Before implementing a district-wide automated comparison, obtain explicit provider approval for this purpose, including frequency and retention. Naver prohibits unauthorized reuse, processing and building a separate local-data DB; Kakao Local responses are for real-time use, not data collection/storage.
- Use independently licensed government datasets for permanent POI data, and manual provider links for individual spot checks where permitted. A provider search miss is not proof of closure.
- Naver Search Local: https://developers.naver.com/docs/serviceapi/search/local/local.md
- Naver terms: https://developers.naver.com/products/terms/
- Kakao Local: https://developers.kakao.com/docs/ko/local/dev-guide
- Kakao policy guidance: https://devtalk.kakao.com/t/local-api-sdk/150397
- Manual sample: https://map.naver.com/p/search/찬솔약국%20동작구 and https://map.kakao.com/?q=찬솔약국%20동작구
- Current public-data-derived corroboration (name, address, phone): https://hosfit.zzxxccvv.com/y/동작구-찬솔약국 ; https://bdt.purpleo.kr/article/20571
