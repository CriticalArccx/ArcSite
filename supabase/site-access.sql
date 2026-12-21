-- =============================================================================
-- ARC-838 — ArcSite access site by site, the way LaunchPad does it.
--
-- Before this, one row in arcapp_authorized_users gave a person one role (admin or editor) for
-- every site they could reach, and allowed_projects = NULL meant "every site, including future
-- ones". Now:
--
--   arcapp_project_members   one row per person per site, with that person's role ON THAT SITE
--                            (admin / editor) and their company. This is the access list. There is
--                            no "all sites" row: a new site starts with nobody on it except
--                            whoever creates it (see saveProject in src/lib/projectRegistry.ts).
--   arcapp_access_requests   someone signed in asking to join a site. That site's admins Admit or
--                            Decline it from Settings → Access, like LaunchPad's Pending Requests.
--
-- arcapp_authorized_users stays as the person record (email + display name), which the
-- assignment pickers read through arcapp_authorized_users_directory(). A trigger keeps it in step
-- with memberships: a person's row appears with their first site, its role/allowed_projects
-- columns mirror their memberships (so anything still reading those keeps working), and it is
-- deleted when their last site is removed.
--
-- The RLS helpers every other policy already calls keep their names and now read memberships:
--   arcapp_user_allowed_project(p)  member of site p (any role)
--   arcapp_is_project_admin(p)      admin of site p  (new)
--   is_arcapp_authorized()          member of at least one site
--   is_arcapp_admin()               admin of at least one site
-- Settings writes now need admin on that site (was: admin anywhere and allowed on that site).
--
-- Migration: everyone keeps exactly the access they had. A person with "All projects" gets a
-- membership on every site that exists today (the built-in three plus arcapp_projects), with
-- their current role on each. Safe to re-run.
--
-- Run after schema.sql, policies.sql and projects-registry.sql.
-- =============================================================================

CREATE TABLE IF NOT EXISTS arcapp_project_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL CHECK (email = lower(btrim(email)) AND email <> ''),
  project_key text NOT NULL CHECK (project_key ~ '^[A-Z][A-Z0-9]{1,15}$'),
  role text NOT NULL DEFAULT 'editor' CHECK (role IN ('admin', 'editor')),
  company text NOT NULL DEFAULT '',
  added_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (email, project_key)
);
CREATE INDEX IF NOT EXISTS arcapp_project_members_project_idx ON arcapp_project_members (project_key);

CREATE TABLE IF NOT EXISTS arcapp_access_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL CHECK (email = lower(btrim(email)) AND email <> ''),
  name text NOT NULL DEFAULT '',
  company text NOT NULL DEFAULT '',
  project_key text NOT NULL CHECK (project_key ~ '^[A-Z][A-Z0-9]{1,15}$'),
  requested_role text NOT NULL DEFAULT 'editor' CHECK (requested_role IN ('admin', 'editor')),
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (email, project_key)
);
CREATE INDEX IF NOT EXISTS arcapp_access_requests_project_idx ON arcapp_access_requests (project_key);


-- ---------------------------------------------------------------------------
-- Helpers. SECURITY DEFINER so policies on arcapp_project_members can call them without
-- recursing into that table's own RLS.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION arcapp_caller_email() RETURNS text
LANGUAGE sql STABLE SET search_path = public
AS $$ SELECT lower(btrim(coalesce(auth.jwt() ->> 'email', ''))) $$;

CREATE OR REPLACE FUNCTION arcapp_user_allowed_project(p text) RETURNS boolean
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM arcapp_project_members m WHERE m.email = arcapp_caller_email() AND m.project_key = p)
$$;

CREATE OR REPLACE FUNCTION arcapp_is_project_admin(p text) RETURNS boolean
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM arcapp_project_members m WHERE m.email = arcapp_caller_email() AND m.project_key = p AND m.role = 'admin')
$$;

CREATE OR REPLACE FUNCTION is_arcapp_authorized() RETURNS boolean
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public
AS $$ SELECT EXISTS (SELECT 1 FROM arcapp_project_members m WHERE m.email = arcapp_caller_email()) $$;

CREATE OR REPLACE FUNCTION is_arcapp_admin() RETURNS boolean
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public
AS $$ SELECT EXISTS (SELECT 1 FROM arcapp_project_members m WHERE m.email = arcapp_caller_email() AND m.role = 'admin') $$;

GRANT EXECUTE ON FUNCTION arcapp_caller_email() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION arcapp_user_allowed_project(text) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION arcapp_is_project_admin(text) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION is_arcapp_authorized() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION is_arcapp_admin() TO authenticated, anon;


-- ---------------------------------------------------------------------------
-- Keep arcapp_authorized_users (the person record) in step with memberships.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION arcapp_sync_person(e text, who text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  projs text[];
  adm boolean;
BEGIN
  SELECT array_agg(project_key ORDER BY project_key), bool_or(role = 'admin')
    INTO projs, adm
    FROM arcapp_project_members WHERE email = e;
  IF projs IS NULL THEN
    DELETE FROM arcapp_authorized_users WHERE lower(email) = e;
  ELSIF EXISTS (SELECT 1 FROM arcapp_authorized_users WHERE lower(email) = e) THEN
    UPDATE arcapp_authorized_users
       SET allowed_projects = projs, role = CASE WHEN adm THEN 'admin' ELSE 'editor' END
     WHERE lower(email) = e;
  ELSE
    INSERT INTO arcapp_authorized_users (email, name, role, allowed_projects, added_by)
    VALUES (e, '', CASE WHEN adm THEN 'admin' ELSE 'editor' END, projs, who);
  END IF;
END
$$;
REVOKE ALL ON FUNCTION arcapp_sync_person(text, text) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION arcapp_project_members_sync() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    PERFORM arcapp_sync_person(OLD.email, OLD.added_by);
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') AND (TG_OP = 'INSERT' OR NEW.email <> OLD.email OR NEW.role <> OLD.role OR NEW.project_key <> OLD.project_key) THEN
    PERFORM arcapp_sync_person(NEW.email, NEW.added_by);
  END IF;
  RETURN NULL;
END
$$;

DROP TRIGGER IF EXISTS arcapp_project_members_sync ON arcapp_project_members;
CREATE TRIGGER arcapp_project_members_sync
  AFTER INSERT OR UPDATE OR DELETE ON arcapp_project_members
  FOR EACH ROW EXECUTE FUNCTION arcapp_project_members_sync();

-- Joining a site settles any request for it.
CREATE OR REPLACE FUNCTION arcapp_project_members_clear_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  DELETE FROM arcapp_access_requests WHERE email = NEW.email AND project_key = NEW.project_key;
  RETURN NULL;
END
$$;

DROP TRIGGER IF EXISTS arcapp_project_members_clear_request ON arcapp_project_members;
CREATE TRIGGER arcapp_project_members_clear_request
  AFTER INSERT ON arcapp_project_members
  FOR EACH ROW EXECUTE FUNCTION arcapp_project_members_clear_request();


-- ---------------------------------------------------------------------------
-- RLS. Site admins manage their own site's members and requests; the project creator
-- (arcapp_is_project_creator(), projects-registry.sql) can manage any site's, so a site is never
-- left with nobody able to let people in.
-- ---------------------------------------------------------------------------

ALTER TABLE arcapp_project_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "members_select" ON arcapp_project_members;
CREATE POLICY "members_select" ON arcapp_project_members
  FOR SELECT TO authenticated
  USING (email = arcapp_caller_email() OR arcapp_is_project_admin(project_key) OR arcapp_is_project_creator());

DROP POLICY IF EXISTS "members_write_site_admins" ON arcapp_project_members;
CREATE POLICY "members_write_site_admins" ON arcapp_project_members
  FOR ALL TO authenticated
  USING (arcapp_is_project_admin(project_key) OR arcapp_is_project_creator())
  WITH CHECK (arcapp_is_project_admin(project_key) OR arcapp_is_project_creator());

ALTER TABLE arcapp_access_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "requests_select" ON arcapp_access_requests;
CREATE POLICY "requests_select" ON arcapp_access_requests
  FOR SELECT TO authenticated
  USING (email = arcapp_caller_email() OR arcapp_is_project_admin(project_key) OR arcapp_is_project_creator());

-- Anyone signed in may ask for a site they aren't on yet, for themselves only.
DROP POLICY IF EXISTS "requests_insert_self" ON arcapp_access_requests;
CREATE POLICY "requests_insert_self" ON arcapp_access_requests
  FOR INSERT TO authenticated
  WITH CHECK (email = arcapp_caller_email() AND NOT arcapp_user_allowed_project(project_key));

-- Admins can adjust the company / role on a request before admitting it.
DROP POLICY IF EXISTS "requests_update_site_admins" ON arcapp_access_requests;
CREATE POLICY "requests_update_site_admins" ON arcapp_access_requests
  FOR UPDATE TO authenticated
  USING (arcapp_is_project_admin(project_key) OR arcapp_is_project_creator())
  WITH CHECK (arcapp_is_project_admin(project_key) OR arcapp_is_project_creator());

-- The requester can withdraw; the site's admins can decline.
DROP POLICY IF EXISTS "requests_delete" ON arcapp_access_requests;
CREATE POLICY "requests_delete" ON arcapp_access_requests
  FOR DELETE TO authenticated
  USING (email = arcapp_caller_email() OR arcapp_is_project_admin(project_key) OR arcapp_is_project_creator());

-- arcapp_authorized_users: rows are created and deleted by the membership trigger only. Admins of
-- any site may still change a person's display name.
DROP POLICY IF EXISTS "authorized_users_write_admins" ON arcapp_authorized_users;
DROP POLICY IF EXISTS "authorized_users_update_admins" ON arcapp_authorized_users;
CREATE POLICY "authorized_users_update_admins" ON arcapp_authorized_users
  FOR UPDATE TO authenticated
  USING (is_arcapp_admin() OR arcapp_is_project_creator())
  WITH CHECK (is_arcapp_admin() OR arcapp_is_project_creator());

-- Settings: admin of THAT site.
DROP POLICY IF EXISTS "settings_write_admins" ON arcapp_settings;
CREATE POLICY "settings_write_admins" ON arcapp_settings
  FOR ALL TO authenticated
  USING (arcapp_is_project_admin(project_key))
  WITH CHECK (arcapp_is_project_admin(project_key));


-- ---------------------------------------------------------------------------
-- Migration: today's access, written out site by site.
-- ---------------------------------------------------------------------------

INSERT INTO arcapp_project_members (email, project_key, role, added_by)
SELECT DISTINCT ON (lower(btrim(a.email)), s.key)
       lower(btrim(a.email)),
       s.key,
       CASE WHEN a.role = 'admin' THEN 'admin' ELSE 'editor' END,
       coalesce(nullif(a.added_by, ''), 'ARC-838 migration')
  FROM arcapp_authorized_users a
  CROSS JOIN LATERAL unnest(
    CASE WHEN a.allowed_projects IS NULL
         THEN ARRAY(SELECT k FROM unnest(ARRAY['STY4', 'SANNT1B', 'RSE1A']) k UNION SELECT project_key FROM arcapp_projects)
         ELSE a.allowed_projects END
  ) AS s(key)
 WHERE btrim(a.email) <> '' AND s.key ~ '^[A-Z][A-Z0-9]{1,15}$'
 ORDER BY lower(btrim(a.email)), s.key, (a.role = 'admin') DESC
ON CONFLICT (email, project_key) DO NOTHING;
