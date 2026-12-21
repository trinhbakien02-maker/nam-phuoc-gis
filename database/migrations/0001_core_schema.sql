-- NAM PHUOC GIS V3.0 — portable PostgreSQL/PostGIS core schema
-- NEW staging database only. No localStorage access or production migration.
-- Provider-specific authentication and row-level security are intentionally deferred.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE organizations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL CHECK (length(trim(name)) > 0),
 status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE projects (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
 project_code text NOT NULL, name text NOT NULL CHECK (length(trim(name)) > 0),
 status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','completed','archived')),
 settings jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (organization_id, project_code), UNIQUE (id, organization_id)
);
-- auth_subject is an opaque UUID from the identity provider selected later.
CREATE TABLE project_memberships (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
 auth_subject uuid NOT NULL,
 role text NOT NULL CHECK (role IN ('project_admin','field_surveyor','technical_reviewer','construction_monitor','viewer')),
 status text NOT NULL DEFAULT 'active' CHECK (status IN ('invited','active','suspended','revoked')),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (project_id, auth_subject)
);
CREATE INDEX project_memberships_subject_idx ON project_memberships(auth_subject, status);

CREATE TABLE households (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
 household_code text, display_name text, commune text, village text,
 identity_status text NOT NULL DEFAULT 'provisional' CHECK (identity_status IN ('provisional','verified','needs_review')),
 status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','archived')),
 canonical_location geometry(Point,4326),
 coordinate_provenance jsonb NOT NULL DEFAULT '{}'::jsonb,
 notes text, legacy_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
 version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 created_by uuid, updated_by uuid,
 CHECK (household_code IS NULL OR length(trim(household_code)) > 0),
 UNIQUE (id, project_id)
);
CREATE UNIQUE INDEX households_project_code_unique
 ON households(project_id, upper(regexp_replace(trim(household_code), '\s+', '', 'g')))
 WHERE household_code IS NOT NULL AND status <> 'archived';
CREATE INDEX households_project_status_idx ON households(project_id,status);
CREATE INDEX households_location_gix ON households USING gist(canonical_location);

CREATE TABLE survey_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
 household_id uuid,
 -- NULL preserves legacy records whose survey group has not yet been classified.
 survey_group text CHECK (survey_group IS NULL OR survey_group IN ('Khảo sát chung','Khảo sát chi tiết','Khảo sát thiết kế')),
 category text, survey_date timestamptz, enumerator_label text,
 status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','reviewed','archived')),
 notes text, legacy_record_id text, legacy_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
 version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 created_by uuid, updated_by uuid,
 FOREIGN KEY (household_id,project_id) REFERENCES households(id,project_id) ON DELETE RESTRICT,
 UNIQUE (project_id,legacy_record_id), UNIQUE (id,project_id)
);
CREATE INDEX survey_events_household_idx ON survey_events(project_id,household_id);
CREATE INDEX survey_events_group_date_idx ON survey_events(project_id,survey_group,survey_date);

CREATE TABLE survey_observations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
 survey_event_id uuid NOT NULL,
 observation_key text NOT NULL, value jsonb NOT NULL, unit text, datum text, method text, source text,
 observed_at timestamptz,
 confidence text CHECK (confidence IS NULL OR confidence IN ('high','medium','low','unknown')),
 legacy_payload jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now(),
 created_by uuid, UNIQUE (survey_event_id,observation_key), UNIQUE (id,project_id),
 FOREIGN KEY (survey_event_id,project_id) REFERENCES survey_events(id,project_id) ON DELETE RESTRICT
);
CREATE INDEX survey_observations_project_idx ON survey_observations(project_id,observation_key);

CREATE TABLE media_assets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
 storage_key text NOT NULL, thumbnail_storage_key text, original_filename text,
 mime_type text NOT NULL, byte_size bigint CHECK (byte_size IS NULL OR byte_size >= 0),
 checksum_sha256 text CHECK (checksum_sha256 IS NULL OR checksum_sha256 ~ '^[0-9a-f]{64}$'),
 captured_at timestamptz, exif_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
 exif_location geometry(Point,4326), device_location geometry(Point,4326), selected_location geometry(Point,4326),
 coordinate_source text CHECK (coordinate_source IS NULL OR coordinate_source IN ('none','exif','device','manual','reviewed')),
 coordinate_review_status text NOT NULL DEFAULT 'not_required'
   CHECK (coordinate_review_status IN ('not_required','pending','reviewed','needs_review')),
 legacy_record_id text, legacy_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
 status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived','deleted')),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
 UNIQUE (project_id,storage_key), UNIQUE (project_id,legacy_record_id), UNIQUE (id,project_id)
);
CREATE INDEX media_assets_project_created_idx ON media_assets(project_id,created_at);
CREATE INDEX media_assets_exif_gix ON media_assets USING gist(exif_location);
CREATE INDEX media_assets_device_gix ON media_assets USING gist(device_location);
CREATE INDEX media_assets_selected_gix ON media_assets USING gist(selected_location);

CREATE TABLE survey_event_media (
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
 survey_event_id uuid NOT NULL,
 media_asset_id uuid NOT NULL,
 relationship text NOT NULL DEFAULT 'evidence', created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (survey_event_id,media_asset_id),
 FOREIGN KEY (survey_event_id,project_id) REFERENCES survey_events(id,project_id) ON DELETE RESTRICT,
 FOREIGN KEY (media_asset_id,project_id) REFERENCES media_assets(id,project_id) ON DELETE RESTRICT
);

CREATE TABLE gis_features (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
 household_id uuid,
 feature_type text NOT NULL CHECK (feature_type IN
 ('household_location','flood_observation','water_level','road_access','evacuation_route','safe_location','public_facility','proposed_build_or_repair','other')),
 name text, geometry geometry(Geometry,4326) NOT NULL, properties jsonb NOT NULL DEFAULT '{}'::jsonb,
 source text, confidence text CHECK (confidence IS NULL OR confidence IN ('high','medium','low','unknown')),
 observed_at timestamptz, status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
 legacy_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 created_by uuid, updated_by uuid,
 FOREIGN KEY (household_id,project_id) REFERENCES households(id,project_id) ON DELETE RESTRICT,
 UNIQUE (id,project_id)
);
CREATE INDEX gis_features_project_type_idx ON gis_features(project_id,feature_type);
CREATE INDEX gis_features_geometry_gix ON gis_features USING gist(geometry);

CREATE TABLE flood_observations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
 gis_feature_id uuid NOT NULL,
 water_level_m numeric, water_level_datum text NOT NULL DEFAULT 'unknown',
 flood_depth_cm numeric CHECK (flood_depth_cm IS NULL OR flood_depth_cm >= 0),
 flood_mark_cm numeric CHECK (flood_mark_cm IS NULL OR flood_mark_cm >= 0),
 road_water_depth_cm numeric CHECK (road_water_depth_cm IS NULL OR road_water_depth_cm >= 0),
 water_flow text, road_passability text, observation_method text, observation_source text,
 observed_at timestamptz,
 confidence text CHECK (confidence IS NULL OR confidence IN ('high','medium','low','unknown')),
 notes text, legacy_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
 FOREIGN KEY (gis_feature_id,project_id) REFERENCES gis_features(id,project_id) ON DELETE RESTRICT
);
CREATE INDEX flood_observations_project_time_idx ON flood_observations(project_id,observed_at);

CREATE TABLE audit_logs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
 actor_subject uuid, action text NOT NULL, entity_type text NOT NULL, entity_id uuid NOT NULL,
 change_id uuid, before_data jsonb, after_data jsonb,
 occurred_at timestamptz NOT NULL DEFAULT now(), metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX audit_logs_project_time_idx ON audit_logs(project_id,occurred_at DESC);
CREATE INDEX audit_logs_entity_idx ON audit_logs(entity_type,entity_id);

CREATE TABLE sync_changes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
 client_change_id uuid NOT NULL, client_device_id uuid NOT NULL,
 entity_type text NOT NULL, entity_id uuid NOT NULL,
 operation text NOT NULL CHECK (operation IN ('create','update','archive','restore')),
 base_version bigint, payload jsonb NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','conflict','rejected')),
 server_version bigint, received_at timestamptz NOT NULL DEFAULT now(),
 resolved_at timestamptz, resolution jsonb,
 UNIQUE (project_id,client_change_id)
);
CREATE INDEX sync_changes_project_status_idx ON sync_changes(project_id,status,received_at);
COMMIT;
