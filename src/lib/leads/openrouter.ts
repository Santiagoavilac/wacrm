import {
  LEAD_CLASSIFICATIONS,
  SYSTEM_PROMPT,
  type LeadClassification,
} from './prompt';

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_MODEL = 'openai/gpt-4o-mini';

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface LeadUpdate {
  classification: LeadClassification;
  score: number;
  summary: string | null;
  name: string | null;
  phone: string | null;
  email: string | null;
  product_interest: string | null;
}

export interface SalesReply {
  reply: string;
  lead: LeadUpdate;
}

class OpenRouterError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.status = status;
  }
}

/** Best-effort extraction of a JSON object from the model's text —
 *  strips markdown code fences some models wrap JSON in regardless of
 *  instructions. */
function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end < start) {
    throw new OpenRouterError('Model reply did not contain JSON');
  }
  return JSON.parse(candidate.slice(start, end + 1));
}

function coerceLead(raw: unknown): LeadUpdate {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<
    string,
    unknown
  >;
  const str = (v: unknown): string | null =>
    typeof v === 'string' && v.trim() ? v.trim() : null;
  const classification = LEAD_CLASSIFICATIONS.includes(
    obj.classification as LeadClassification
  )
    ? (obj.classification as LeadClassification)
    : 'tibio';
  const scoreNum =
    typeof obj.score === 'number' ? obj.score : Number(obj.score);
  const score = Number.isFinite(scoreNum)
    ? Math.min(100, Math.max(0, Math.round(scoreNum)))
    : 0;
  return {
    classification,
    score,
    summary: str(obj.summary),
    name: str(obj.name),
    phone: str(obj.phone),
    email: str(obj.email),
    product_interest: str(obj.product_interest),
  };
}

/**
 * Ask OpenRouter for the next sales turn. Returns the plain-text reply
 * for the visitor plus a structured lead read the model derived from
 * the whole conversation so far — one call does both jobs.
 */
export async function generateSalesReply(
  history: ChatTurn[],
  timeoutMs = 20_000
): Promise<SalesReply> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new OpenRouterError('OPENROUTER_API_KEY is not configured', 500);
  }
  const model = process.env.OPENROUTER_MODEL || DEFAULT_MODEL;

  let res: Response;
  try {
    res = await fetch(OPENROUTER_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        // OpenRouter uses these to attribute usage — harmless if the
        // site URL doesn't resolve publicly (e.g. localhost).
        'HTTP-Referer':
          process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000',
        // ASCII-only: header values are ByteStrings, an em dash here
        // throws "Cannot convert argument to a ByteString".
        'X-Title': 'Agrimaster CRM - Landing Chat',
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...history],
        temperature: 0.6,
        max_tokens: 500,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new OpenRouterError(`No se pudo contactar a OpenRouter: ${msg}`, 502);
  }

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new OpenRouterError(
      `OpenRouter respondió ${res.status}: ${body.slice(0, 300)}`,
      502
    );
  }

  const data = (await res.json().catch(() => null)) as {
    choices?: { message?: { content?: string } }[];
  } | null;
  const text = data?.choices?.[0]?.message?.content;
  if (!text || !text.trim()) {
    throw new OpenRouterError('OpenRouter devolvió una respuesta vacía');
  }

  try {
    const parsed = extractJson(text) as { reply?: unknown; lead?: unknown };
    const reply =
      typeof parsed.reply === 'string' && parsed.reply.trim()
        ? parsed.reply.trim()
        : null;
    if (!reply) throw new Error('missing reply field');
    return { reply, lead: coerceLead(parsed.lead) };
  } catch {
    // Model ignored the JSON instruction — fall back to showing the raw
    // text so the conversation doesn't just die, with a neutral lead read.
    return {
      reply: text.trim(),
      lead: {
        classification: 'tibio',
        score: 0,
        summary: null,
        name: null,
        phone: null,
        email: null,
        product_interest: null,
      },
    };
  }
}

export { OpenRouterError };
