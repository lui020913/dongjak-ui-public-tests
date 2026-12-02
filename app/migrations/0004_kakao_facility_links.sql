-- Link-only references; facility_key is a hash of independently supplied facility identity.
CREATE TABLE IF NOT EXISTS kakao_facility_links (
 facility_key TEXT PRIMARY KEY NOT NULL,
 place_id TEXT NOT NULL,
 place_url TEXT NOT NULL CHECK (place_url = 'https://place.map.kakao.com/' || place_id)
);
