CREATE TABLE IF NOT EXISTS site_state (name text PRIMARY KEY, value text NOT NULL, updated_at timestamptz(3) NOT NULL);
GRANT SELECT, INSERT, UPDATE ON site_state TO alakademia_app, alakademia_backup;
