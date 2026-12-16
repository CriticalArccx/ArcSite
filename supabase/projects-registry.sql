-- ---------------------------------------------------------------------------
-- NOT YET APPLIED — arcapp_projects: projects added from inside ArcSite (ARC-756).
--
-- STY4, SAN-NT1B and RSE1A stay built into src/lib/project.ts. Any other project is a row here,
-- created with Projects → New project; it appears in the project picker without a code change or
-- deploy. project_key is also the prefix of its LaunchPad tables (<KEY>dropdownoptions,
-- <KEY>BackEndData, <KEY>Assets, <KEY>RTFT, ...) and the project_key every arcapp_* row is
-- stamped with, so it's upper-case letters and digits only and never changes once created.
--
-- Only cbaldwin@criticalarccx.com can create or change these rows (and, for a new project, write
-- its arcapp_settings before anyone is assigned to it). Everyone can read them, so the picker
-- can list them; who can open a project is still arcapp_authorized_users.allowed_projects.
--
-- Run once in the Supabase SQL editor. Safe to run again.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS arcapp_projects (
  project_key  text PRIMARY KEY CHECK (project_key ~ '^[A-Z][A-Z0-9]{1,15}$'),
  label        text NOT NULL,
  site_name    text NOT NULL DEFAULT '',
  -- {"siteLogging": bool, "cxAlloyActions": bool} — see Capability in src/lib/project.ts.
  capabilities jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Setup notes / manual checklist ticks from the setup card.
  setup        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_by   text,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION arcapp_is_project_creator() RETURNS boolean
LANGUAGE sql STABLE SET search_path = public
AS $$ SELECT lower(coalesce(auth.jwt() ->> 'email', '')) = 'cbaldwin@criticalarccx.com' $$;

GRANT EXECUTE ON FUNCTION arcapp_is_project_creator() TO authenticated, anon;

ALTER TABLE arcapp_projects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "projects_select_public" ON arcapp_projects;
CREATE POLICY "projects_select_public" ON arcapp_projects
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "projects_write_creator" ON arcapp_projects;
CREATE POLICY "projects_write_creator" ON arcapp_projects
  FOR ALL TO authenticated
  USING (arcapp_is_project_creator())
  WITH CHECK (arcapp_is_project_creator());

-- The project creator can also write a new project's settings, even before they're assigned to it
-- (settings_write_admins in policies.sql needs admin + allowed project).
DROP POLICY IF EXISTS "settings_write_project_creator" ON arcapp_settings;
CREATE POLICY "settings_write_project_creator" ON arcapp_settings
  FOR ALL TO authenticated
  USING (arcapp_is_project_creator())
  WITH CHECK (arcapp_is_project_creator());
