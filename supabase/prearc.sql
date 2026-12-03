-- =============================================================================
-- NOT YET APPLIED — Pre-Arc module (ArcLab redesign, requested 2026-12-03).
--
-- The Pre-Arc screen (src/pages/arcapp/pages/PreArcPage.tsx) keeps the PIM checklist answers, the
-- team, per-task status/assignee/proof settings, notes, proofs of completion and the automation
-- run log here, shared by everyone on the project. Run this whole file once in the Supabase SQL
-- editor, after schema.sql and policies.sql (it uses is_arcapp_authorized() and
-- arcapp_user_allowed_project() from policies.sql). Every statement is idempotent.
--
-- Until it is applied the Pre-Arc screen shows a "Pre-Arc isn't set up yet" notice instead of
-- failing.
--
-- Layout, chosen so two people editing at once don't overwrite each other:
--   arcapp_prearc_state    one row per project per setting key (an answer, a date, one group's
--                          members, one gear list ...), upserted key by key.
--   arcapp_prearc_tasks    one row per project per task; the browser upserts only the columns it
--                          changes (status, assignee, automation off, proof rules).
--   arcapp_prearc_entries  notes and proof-of-completion entries, one row each (insert/delete only).
--   arcapp_prearc_runs     the Google Workspace automation log. Written only by the
--                          prearc-automations Edge Function (service role); read by everyone.
--
-- RLS: any authorized ArcSite user can read; writing needs an authorized user who is allowed on
-- that row's project_key (same pattern as arcapp_lessons_learned).
-- =============================================================================


-- -----------------------------------------------------------------------------
-- arcapp_prearc_state — project-level answers and settings, one row per key.
--
-- state_key                       value (jsonb)
--   answer:<PIM item id>          {"answer": "yes"|"no"|"later"|null, "asked": true|false}
--   sr0 | kick                    "YYYY-MM-DD"
--   team                          "one name per line"
--   reqs                          ["requirement", ...]
--   members:<group key>           [{"name": "...", "email": "..."}, ...]
--   gear:<safety|equip|office>    ["item", ...]
--   std:<tasks|welcome|crit|cal|digest>   {"off": true}
--   config:driveFolder            "<Drive folder id or URL>"
--   config:rtftTemplate           "<Google Sheet id or URL>"
--   calEvents                     {"kick": "<event id>", "sr0": "<event id>", "pim": "<event id>"}  (server-written)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS arcapp_prearc_state (
  project_key text NOT NULL,
  state_key text NOT NULL,
  value jsonb,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_key, state_key)
);


-- -----------------------------------------------------------------------------
-- arcapp_prearc_tasks — per-task settings. task_id is the task's name from the catalogue in
-- src/pages/arcapp/prearc/core.ts (or a generated one such as "Order Hard hats",
-- "Ask later: Tamper Seals Required?", "Client requirement: ...").
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS arcapp_prearc_tasks (
  project_key text NOT NULL,
  task_id text NOT NULL,
  status text CHECK (status IS NULL OR status IN ('doing', 'done')),
  assignee text,                 -- a person's name from one of the task's groups; NULL = whole group
  auto_off boolean,              -- automation switched off for this task
  proof_required boolean,        -- NULL = the default for the task
  proof_type text CHECK (proof_type IS NULL OR proof_type IN ('text', 'link', 'code', 'auto')),
  proof_label text,              -- name of the code for proof_type = 'code'
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_key, task_id)
);


-- -----------------------------------------------------------------------------
-- arcapp_prearc_entries — notes and proofs of completion.
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS arcapp_prearc_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_key text NOT NULL,
  task_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('note', 'proof')),
  body text NOT NULL DEFAULT '',
  link text NOT NULL DEFAULT '',
  code text NOT NULL DEFAULT '',
  author text NOT NULL DEFAULT '',        -- display name ("ArcSite automation" for automated entries)
  created_by text,                        -- signed-in email that saved it
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT arcapp_prearc_entries_link_http CHECK (link = '' OR link ~* '^https?://')
);

CREATE INDEX IF NOT EXISTS arcapp_prearc_entries_task_idx ON arcapp_prearc_entries (project_key, task_id, created_at);


-- -----------------------------------------------------------------------------
-- arcapp_prearc_runs — Google Workspace automation log (server-written).
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS arcapp_prearc_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_key text NOT NULL,
  task_id text,                           -- NULL for "always on" automations
  rule text NOT NULL,                     -- 'task' or the always-on key (welcome, crit, cal, digest)
  service text NOT NULL,                  -- Chat | Gmail | Calendar | Drive | Sheets
  outcome text NOT NULL CHECK (outcome IN ('sent', 'manual', 'failed', 'skipped')),
  summary text NOT NULL DEFAULT '',
  recipients text NOT NULL DEFAULT '',
  detail text NOT NULL DEFAULT '',
  run_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS arcapp_prearc_runs_project_idx ON arcapp_prearc_runs (project_key, created_at DESC);


-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------

ALTER TABLE arcapp_prearc_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE arcapp_prearc_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE arcapp_prearc_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE arcapp_prearc_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "prearc_state_select_authorized" ON arcapp_prearc_state;
CREATE POLICY "prearc_state_select_authorized" ON arcapp_prearc_state
  FOR SELECT TO authenticated USING (is_arcapp_authorized());
DROP POLICY IF EXISTS "prearc_state_write_project" ON arcapp_prearc_state;
CREATE POLICY "prearc_state_write_project" ON arcapp_prearc_state
  FOR ALL TO authenticated
  USING (is_arcapp_authorized() AND arcapp_user_allowed_project(project_key))
  WITH CHECK (is_arcapp_authorized() AND arcapp_user_allowed_project(project_key));

DROP POLICY IF EXISTS "prearc_tasks_select_authorized" ON arcapp_prearc_tasks;
CREATE POLICY "prearc_tasks_select_authorized" ON arcapp_prearc_tasks
  FOR SELECT TO authenticated USING (is_arcapp_authorized());
DROP POLICY IF EXISTS "prearc_tasks_write_project" ON arcapp_prearc_tasks;
CREATE POLICY "prearc_tasks_write_project" ON arcapp_prearc_tasks
  FOR ALL TO authenticated
  USING (is_arcapp_authorized() AND arcapp_user_allowed_project(project_key))
  WITH CHECK (is_arcapp_authorized() AND arcapp_user_allowed_project(project_key));

DROP POLICY IF EXISTS "prearc_entries_select_authorized" ON arcapp_prearc_entries;
CREATE POLICY "prearc_entries_select_authorized" ON arcapp_prearc_entries
  FOR SELECT TO authenticated USING (is_arcapp_authorized());
DROP POLICY IF EXISTS "prearc_entries_write_project" ON arcapp_prearc_entries;
CREATE POLICY "prearc_entries_write_project" ON arcapp_prearc_entries
  FOR ALL TO authenticated
  USING (is_arcapp_authorized() AND arcapp_user_allowed_project(project_key))
  WITH CHECK (is_arcapp_authorized() AND arcapp_user_allowed_project(project_key));

-- Runs: read-only for users. The Edge Function writes with the service role, which bypasses RLS,
-- so the log can't be faked from the browser.
DROP POLICY IF EXISTS "prearc_runs_select_authorized" ON arcapp_prearc_runs;
CREATE POLICY "prearc_runs_select_authorized" ON arcapp_prearc_runs
  FOR SELECT TO authenticated USING (is_arcapp_authorized());


-- -----------------------------------------------------------------------------
-- Realtime: the screen listens for changes so everyone sees edits live. Optional; without it the
-- screen still refreshes when the window regains focus.
-- -----------------------------------------------------------------------------

DO $$
DECLARE t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['arcapp_prearc_state', 'arcapp_prearc_tasks', 'arcapp_prearc_entries', 'arcapp_prearc_runs'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      END IF;
    END LOOP;
  END IF;
END $$;


-- -----------------------------------------------------------------------------
-- OPTIONAL — weekly digest and critical-path alerts on a schedule.
--
-- The "Weekly digest" and "Critical-path alerts" automations can be run from the Automations tab
-- at any time. To have them run by themselves, enable the pg_cron and pg_net extensions
-- (Database → Extensions) and schedule a call to the Edge Function with the cron secret set as
-- the PREARC_CRON_SECRET function secret. Replace <project-ref>, <anon key> and <cron secret>:
--
-- SELECT cron.schedule('prearc-weekly-digest', '0 13 * * 1', $cron$
--   SELECT net.http_post(
--     url := 'https://<project-ref>.supabase.co/functions/v1/prearc-automations',
--     headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer <anon key>'),
--     body := jsonb_build_object('mode', 'cron', 'job', 'digest', 'secret', '<cron secret>')
--   );
-- $cron$);
--
-- SELECT cron.schedule('prearc-critical-alerts', '0 14 * * 1-5', $cron$
--   SELECT net.http_post(
--     url := 'https://<project-ref>.supabase.co/functions/v1/prearc-automations',
--     headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer <anon key>'),
--     body := jsonb_build_object('mode', 'cron', 'job', 'crit', 'secret', '<cron secret>')
--   );
-- $cron$);
-- -----------------------------------------------------------------------------
