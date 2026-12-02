# Kakao Local live facility details
- Existing app: enable Kakao Map and register REST API key as encrypted Pages secret KAKAO_LOCAL_REST_API_KEY (preview and production separately).
- Keep KAKAO_LOCAL_LIVE_ENABLED unset until provider quota and Cloudflare edge rate-limiting on POST /api/facility-kakao are configured and preview verification passes. The local 30/minute per-isolate guard is not a global rate limit; Origin is not authentication.
- When ready, set KAKAO_LOCAL_LIVE_ENABLED=1 in the relevant environment. The button appears for missing facility information only; upstream call requires a tap. Exact unique facility name and <=80m proximity; ambiguous result stays empty.
- No response persistence or AI input; separate live provider attribution. Independently licensed public data remains the permanent database.
- No key values in chat, git, logs, or client bundles. Verify preview first.
