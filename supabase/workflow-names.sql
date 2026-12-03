-- =============================================================================
-- NOT YET APPLIED — ArcLab redesign, Settings → Workflows (requested 2026-12-03).
--
-- The redesign shows each workflow with a name ("Functional test", "Generator") above the
-- activity types it covers. Workflows had no name until now, so this adds an optional `name`
-- column to arcapp_workflows. Until it's applied the app just shows each workflow's activities
-- as its title and hides the name field (see src/lib/workflowNames.ts).
--
-- Run once in the Supabase SQL editor after schema.sql and policies.sql. Idempotent.
-- No new policy needed: arcapp_workflows' existing row policies (policies.sql) already cover
-- reading and updating this column.
-- =============================================================================

ALTER TABLE arcapp_workflows ADD COLUMN IF NOT EXISTS name text NOT NULL DEFAULT '';
