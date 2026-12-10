import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Lazy, shared service-role client for the public landing chat.
// Mirrors src/lib/ai/admin-client.ts — the chat widget is unauthenticated
// (no auth.uid()), so leads are written through the service role.
let _adminClient: SupabaseClient | null = null;

export function supabaseAdmin(): SupabaseClient {
  if (!_adminClient) {
    _adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );
  }
  return _adminClient;
}
