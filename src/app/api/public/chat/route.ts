import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/leads/admin-client';
import {
  generateSalesReply,
  OpenRouterError,
  type ChatTurn,
} from '@/lib/leads/openrouter';

export const runtime = 'nodejs';
export const maxDuration = 30;

const MAX_TURNS = 30;
const MAX_MESSAGE_LEN = 2000;

// Best-effort in-memory rate limit — resets per serverless instance,
// which is fine for a pilot's traffic volume; it's here to blunt
// accidental loops/abuse, not to be airtight.
const RATE_LIMIT = { windowMs: 60_000, max: 20 };
const hits = new Map<string, { count: number; resetAt: number }>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = hits.get(ip);
  if (!entry || entry.resetAt < now) {
    hits.set(ip, { count: 1, resetAt: now + RATE_LIMIT.windowMs });
    return false;
  }
  entry.count += 1;
  return entry.count > RATE_LIMIT.max;
}

interface RequestBody {
  sessionId?: unknown;
  messages?: unknown;
}

export async function POST(req: NextRequest) {
  const ip =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  if (isRateLimited(ip)) {
    return NextResponse.json(
      { error: 'Demasiados mensajes, esperá un momento.' },
      { status: 429 }
    );
  }

  let body: RequestBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 });
  }

  const sessionId =
    typeof body.sessionId === 'string' ? body.sessionId.slice(0, 100) : '';
  if (!sessionId) {
    return NextResponse.json({ error: 'Falta sessionId' }, { status: 400 });
  }

  const rawMessages = Array.isArray(body.messages) ? body.messages : [];
  const history: ChatTurn[] = rawMessages
    .filter(
      (m): m is ChatTurn =>
        !!m &&
        typeof m === 'object' &&
        (m.role === 'user' || m.role === 'assistant') &&
        typeof m.content === 'string' &&
        m.content.trim().length > 0
    )
    .slice(-MAX_TURNS)
    .map((m) => ({
      role: m.role,
      content: m.content.slice(0, MAX_MESSAGE_LEN),
    }));

  if (history.length === 0 || history[history.length - 1].role !== 'user') {
    return NextResponse.json(
      { error: 'Se espera el último mensaje del visitante' },
      { status: 400 }
    );
  }

  let result;
  try {
    result = await generateSalesReply(history);
  } catch (err) {
    const status = err instanceof OpenRouterError ? err.status : 502;
    const message = err instanceof Error ? err.message : 'Error inesperado';
    console.error('[public/chat] generateSalesReply failed:', message);
    return NextResponse.json(
      {
        error:
          'No pudimos responder justo ahora, intentá de nuevo en un momento.',
      },
      { status }
    );
  }

  const transcript = [
    ...history,
    { role: 'assistant' as const, content: result.reply },
  ].map((m) => ({ ...m, at: new Date().toISOString() }));

  const { lead } = result;
  const admin = supabaseAdmin();
  const { error: dbError } = await admin.from('landing_leads').upsert(
    {
      session_id: sessionId,
      classification: lead.classification,
      score: lead.score,
      summary: lead.summary,
      name: lead.name,
      phone: lead.phone,
      email: lead.email,
      product_interest: lead.product_interest,
      transcript,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'session_id' }
  );

  if (dbError) {
    // Don't fail the visitor's chat over a logging problem — they still
    // get their reply, we just lose this turn's lead record.
    console.error('[public/chat] failed to upsert lead:', dbError.message);
  }

  return NextResponse.json({ reply: result.reply });
}
