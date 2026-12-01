-- Apply to dongjak-seoul-facilities before deploying the new sync Worker.
-- Published table and Pages API remain backward compatible.
CREATE TABLE IF NOT EXISTS seoul_facility_stage (
 id TEXT NOT NULL, source_id TEXT NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL,
 lng REAL NOT NULL, lat REAL NOT NULL, address TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
 website TEXT NOT NULL DEFAULT '', source TEXT NOT NULL, updated TEXT NOT NULL DEFAULT '', run_id TEXT NOT NULL,
 PRIMARY KEY (run_id,id)
);
CREATE INDEX IF NOT EXISTS idx_seoul_stage_source_run ON seoul_facility_stage(source_id,run_id);
