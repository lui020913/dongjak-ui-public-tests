-- Aggregate counts only; never store facility or user data.
CREATE TABLE IF NOT EXISTS kakao_local_daily_quota (
 day TEXT PRIMARY KEY NOT NULL,
 calls INTEGER NOT NULL CHECK (calls BETWEEN 1 AND 1000)
);
