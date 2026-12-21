-- Regression: legacy surveys with no classified survey group must remain importable.
BEGIN;
INSERT INTO organizations (name) VALUES ('Schema test organization') RETURNING id AS organization_id \gset
INSERT INTO projects (organization_id, project_code, name)
VALUES (:'organization_id', 'SCHEMA-NULL-GROUP', 'Schema null-group test')
RETURNING id AS project_id \gset
INSERT INTO survey_events (project_id, survey_group, legacy_record_id)
VALUES (:'project_id', NULL, 'legacy-no-group')
RETURNING id AS survey_event_id \gset
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM survey_events
    WHERE legacy_record_id = 'legacy-no-group' AND survey_group IS NULL
  ) THEN
    RAISE EXCEPTION 'NULL survey_group was not preserved';
  END IF;
END $$;
ROLLBACK;
