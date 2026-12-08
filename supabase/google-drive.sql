-- ---------------------------------------------------------------------------
-- NOT YET APPLIED — Google Drive connection for Joint Pack photos (ARC-638, requested 2026-12-07).
--
-- Each person can connect their own Google account from the Joint Packs page. Their photos are
-- then uploaded to Drive with their own access, so Drive's history shows who took them, instead
-- of the shared Apps Script account. The google-drive Edge Function does the uploading
-- (supabase/functions/google-drive/index.ts).
--
-- Holds Google refresh tokens, so RLS is on with NO policies: only the Edge Function, using the
-- service role, can read or write it. The browser never sees a token. Safe to run again.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS arcapp_google_drive_accounts (
  email text PRIMARY KEY,          -- the ArcSite sign-in email, lowercased
  google_email text NOT NULL,      -- the Google account that approved access (must match email)
  refresh_token text NOT NULL,
  connected_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  last_error text
);
ALTER TABLE arcapp_google_drive_accounts ENABLE ROW LEVEL SECURITY;
