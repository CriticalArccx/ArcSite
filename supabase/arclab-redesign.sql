-- =============================================================================
-- NOT YET APPLIED — ArcLab redesign (requested 2026-12-03).
--
-- New tables for features the "ArcSite — ArcLab redesign" adds. Run this whole file once in the
-- Supabase SQL editor, after schema.sql and policies.sql. Every statement is idempotent.
--
-- Pre-Arc's tables are in supabase/prearc.sql.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- arcapp_trainings — the "Help & Training" panel on every screen.
--
-- Each module's help panel lists step-by-step ScribeHow guides for that module. Admins add,
-- edit and remove them from the panel itself. `module` is the module id from
-- src/arclab/modules.ts (dashboard, todo, tamperseals, ...). `project_key` NULL means the guide
-- shows on every project; a project key limits it to that project.
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS arcapp_trainings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_key text,                      -- NULL = all projects
  module text NOT NULL,
  title text NOT NULL,
  url text NOT NULL,                     -- the ScribeHow guide (or any https link)
  steps integer,                         -- shown as "ScribeHow guide · N steps"
  sort_order integer NOT NULL DEFAULT 0,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT arcapp_trainings_url_https CHECK (url ~* '^https://')
);

CREATE INDEX IF NOT EXISTS arcapp_trainings_module_idx ON arcapp_trainings (module, sort_order);

ALTER TABLE arcapp_trainings ENABLE ROW LEVEL SECURITY;

-- Any authorized ArcSite user can read the guides; only admins can change them.
DROP POLICY IF EXISTS "trainings_select_authorized" ON arcapp_trainings;
CREATE POLICY "trainings_select_authorized" ON arcapp_trainings
  FOR SELECT TO authenticated
  USING (is_arcapp_authorized());

DROP POLICY IF EXISTS "trainings_write_admin" ON arcapp_trainings;
CREATE POLICY "trainings_write_admin" ON arcapp_trainings
  FOR ALL TO authenticated
  USING (is_arcapp_admin())
  WITH CHECK (is_arcapp_admin());
