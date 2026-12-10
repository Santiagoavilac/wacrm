-- ============================================================
-- LANDING LEADS — captured by the public sales chatbot on `/`.
-- No account_id: this deployment is single-tenant (Agrimaster), and
-- the chat runs unauthenticated, so there's no auth.uid() to scope by.
-- Rows are written exclusively by the service role from the chat API
-- route; any signed-in teammate can read/triage them.
-- ============================================================
CREATE TABLE IF NOT EXISTS landing_leads (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  -- Client-generated id that groups every turn of one visitor's chat
  -- session so the row can be updated in place turn after turn.
  session_id TEXT NOT NULL UNIQUE,
  name TEXT,
  phone TEXT,
  email TEXT,
  product_interest TEXT,
  -- Free-text one-liner the model writes summarizing intent, kept
  -- short for the admin table view.
  summary TEXT,
  classification TEXT NOT NULL DEFAULT 'tibio'
    CHECK (classification IN ('caliente', 'tibio', 'frio')),
  score SMALLINT NOT NULL DEFAULT 0 CHECK (score BETWEEN 0 AND 100),
  -- Full turn-by-turn transcript: [{ role: 'user' | 'assistant', content, at }]
  transcript JSONB NOT NULL DEFAULT '[]'::jsonb,
  contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_landing_leads_created
  ON landing_leads(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_landing_leads_classification
  ON landing_leads(classification, score DESC);

ALTER TABLE landing_leads ENABLE ROW LEVEL SECURITY;

-- Any signed-in teammate can triage leads. No INSERT/DELETE policy for
-- authenticated — rows are created/updated only via the service role
-- (the public chat endpoint has no session), and deleting is left to
-- the service role / SQL console to avoid accidental data loss.
DROP POLICY IF EXISTS landing_leads_select ON landing_leads;
CREATE POLICY landing_leads_select ON landing_leads FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS landing_leads_update ON landing_leads;
CREATE POLICY landing_leads_update ON landing_leads FOR UPDATE
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- Only classification / contact linking are meaningful edits from the
-- admin UI; keep the AI-authored fields (transcript, summary, score)
-- immutable from the client at the column-privilege level.
REVOKE UPDATE ON landing_leads FROM authenticated;
GRANT UPDATE (classification, contact_id, updated_at) ON landing_leads TO authenticated;
