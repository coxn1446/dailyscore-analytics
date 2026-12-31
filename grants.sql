-- The product runtime role is not granted here.
-- PUBLIC is cleared so a default login cannot read this schema.
-- After this file, grant only the analytics role:
--   GRANT USAGE ON SCHEMA analytics TO analytics_app;
--   GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA analytics TO analytics_app;

REVOKE ALL ON SCHEMA analytics FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA analytics FROM PUBLIC;
