import { NextRequest, NextResponse } from 'next/server';
import { Type } from '@google/genai';
import { getGeminiClient } from '@/lib/gemini';

export const runtime = 'nodejs';

const RATE_LIMIT_MAX_REQUESTS = 30;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const MAX_RATE_LIMIT_KEYS = 1000;
const MAX_EXCLUDE_TITLES = 50;
const MAX_TITLE_LENGTH = 140;
const MAX_DESC_LENGTH = 420;
const ALLOWED_DOMAINS = new Set([
  'All',
  'Tech',
  'Science',
  'Business',
  'Society',
  'World',
  'Ideas',
  'Leadership',
  'Culture',
]);

export interface TopicSource {
  url: string;
  title?: string;
}

export interface GeneratedTopic {
  id: string;
  title: string;
  description: string;
  domain: string;
  targetSec: 60 | 90;
  dateKey: string;
  isDaily: boolean;
  whyNow?: string;
  sources: TopicSource[];
}

const GROUNDING_COOLDOWN_MS = 10 * 60 * 1000;

const globalForTopics = globalThis as typeof globalThis & {
  __topicsRateLimitMap?: Map<string, number[]>;
  __dailyTopicCache?: Map<string, GeneratedTopic>;
  __topicsGroundingCooldownUntil?: number;
};

const rateLimitMap = globalForTopics.__topicsRateLimitMap ?? new Map<string, number[]>();
globalForTopics.__topicsRateLimitMap = rateLimitMap;

const dailyTopicCache = globalForTopics.__dailyTopicCache ?? new Map<string, GeneratedTopic>();
globalForTopics.__dailyTopicCache = dailyTopicCache;

function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;

  if (rateLimitMap.size > MAX_RATE_LIMIT_KEYS) {
    for (const [key, timestamps] of rateLimitMap.entries()) {
      const active = timestamps.filter((ts) => ts > windowStart);
      if (active.length === 0) rateLimitMap.delete(key);
      else rateLimitMap.set(key, active);
    }
  }

  const recent = (rateLimitMap.get(ip) ?? []).filter((ts) => ts > windowStart);
  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    const retryAfterSec = Math.max(1, Math.ceil((recent[0] + RATE_LIMIT_WINDOW_MS - now) / 1000));
    rateLimitMap.set(ip, recent);
    return { allowed: false, retryAfterSec };
  }

  recent.push(now);
  rateLimitMap.set(ip, recent);
  return { allowed: true, retryAfterSec: 0 };
}

function isSameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  const expectedHost = (req.headers.get('x-forwarded-host') || req.headers.get('host') || '')
    .split(',')[0]
    .trim();
  if (!expectedHost) return true;
  try {
    const originUrl = new URL(origin);
    if (originUrl.host === expectedHost) return true;
    const expectedHostname = expectedHost.split(':')[0].toLowerCase();
    const isLocalProxyHost =
      expectedHostname === 'localhost' ||
      expectedHostname === '127.0.0.1' ||
      expectedHostname === '0.0.0.0';
    if (isLocalProxyHost && originUrl.hostname.toLowerCase().endsWith('.run.app')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function sanitizePlainText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function normalizeDateKey(raw: unknown): string {
  if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) {
    return raw.trim();
  }
  return new Date().toISOString().slice(0, 10);
}

function sanitizeUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function extractSources(steps: unknown): TopicSource[] {
  if (!Array.isArray(steps)) return [];
  const seen = new Set<string>();
  const out: TopicSource[] = [];

  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    const s = step as { type?: string; content?: unknown[] };
    if (s.type !== 'model_output' || !Array.isArray(s.content)) continue;

    for (const block of s.content) {
      if (!block || typeof block !== 'object') continue;
      const b = block as { type?: string; annotations?: unknown[] };
      if (b.type !== 'text' || !Array.isArray(b.annotations)) continue;

      for (const ann of b.annotations) {
        if (!ann || typeof ann !== 'object') continue;
        const a = ann as { type?: string; url?: string; title?: string };
        if (a.type === 'url_citation' && a.url) {
          const cleanUrl = sanitizeUrl(a.url);
          if (cleanUrl && !seen.has(cleanUrl)) {
            seen.add(cleanUrl);
            const cleanTitle = sanitizePlainText(a.title, 80);
            out.push(cleanTitle ? { url: cleanUrl, title: cleanTitle } : { url: cleanUrl });
          }
        }
      }
    }
  }

  return out.slice(0, 3);
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const cleaned = text.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function trimAtWordBoundary(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  const slice = text.slice(0, maxLen);
  const lastSpace = slice.lastIndexOf(' ');
  const cutoff = lastSpace > Math.floor(maxLen * 0.6) ? lastSpace : maxLen;
  return `${slice.slice(0, cutoff).replace(/[,;:\-–—]+$/, '').trim()}…`;
}

function toGeneratedTopic(
  raw: unknown,
  dateKey: string,
  isDaily: boolean,
  sources: TopicSource[],
  index: number
): GeneratedTopic | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawTitle = sanitizePlainText(obj.title, MAX_TITLE_LENGTH + 40);
  const title = trimAtWordBoundary(rawTitle, MAX_TITLE_LENGTH);
  const rawDescription = sanitizePlainText(obj.description, MAX_DESC_LENGTH + 220);
  const description = trimAtWordBoundary(rawDescription, MAX_DESC_LENGTH);
  if (!title || !description) return null;

  const domain = sanitizePlainText(obj.domain, 20).toUpperCase() || 'IDEAS';
  const rawSec = Number(obj.targetSec);
  const targetSec: 60 | 90 = rawSec >= 80 ? 90 : 60;
  const rawWhyNow = sanitizePlainText(obj.whyNow, 340);
  const whyNow = trimAtWordBoundary(rawWhyNow, 260);

  return {
    id: `${isDaily ? 'daily' : 'topic'}-${dateKey}-${Date.now().toString(36)}-${index}-${Math.random()
      .toString(36)
      .slice(2, 6)}`,
    title,
    description,
    domain,
    targetSec,
    dateKey,
    isDaily,
    ...(whyNow ? { whyNow } : {}),
    sources: isDaily || index === 0 ? sources : [],
  };
}

export async function POST(req: NextRequest) {
  try {
    if (!isSameOrigin(req)) {
      return NextResponse.json({ error: 'Cross-origin requests are not allowed.' }, { status: 403 });
    }

    const rateLimit = checkRateLimit(getClientIp(req));
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: `Too many topic requests. Please wait ${rateLimit.retryAfterSec}s and try again.` },
        { status: 429, headers: { 'Retry-After': String(rateLimit.retryAfterSec) } }
      );
    }

    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const mode = body.mode === 'discover' ? 'discover' : 'daily';
    const dateKey = normalizeDateKey(body.date);
    const forceRefresh = body.force === true;
    const rawDomain = typeof body.domain === 'string' ? body.domain.trim() : 'All';
    const domain = ALLOWED_DOMAINS.has(rawDomain) ? rawDomain : 'All';
    const rawCount = Number(body.count);
    const count = mode === 'daily' ? 1 : Number.isFinite(rawCount) ? Math.max(1, Math.min(4, Math.round(rawCount))) : 1;

    const excludeTitles = Array.isArray(body.excludeTitles)
      ? body.excludeTitles
          .map((item) => sanitizePlainText(item, MAX_TITLE_LENGTH))
          .filter(Boolean)
          .slice(0, MAX_EXCLUDE_TITLES)
      : [];

    if (mode === 'daily' && !forceRefresh) {
      const cached = dailyTopicCache.get(dateKey);
      if (cached) {
        return NextResponse.json({ topic: cached, topics: [cached], cached: true });
      }
    }

    let ai;
    try {
      ai = getGeminiClient();
    } catch {
      return NextResponse.json(
        { error: 'Server is missing API_KEY (or GEMINI_API_KEY) configuration.' },
        { status: 500 }
      );
    }

    const excludeBlock =
      excludeTitles.length > 0
        ? `\nDo NOT repeat or closely paraphrase any of these previously seen topics:\n${excludeTitles
            .map((t) => `- ${t}`)
            .join('\n')}`
        : '';

    const domainLine =
      domain !== 'All'
        ? `Focus specifically on the domain: ${domain}.`
        : 'Pick fresh, varied domains across tech, science, business, economics, policy, society, leadership, and culture.';

    const prompt =
      mode === 'daily'
        ? `Today's date is ${dateKey}. Use Google Search to find one fascinating, timely, real-world story, debate, breakthrough, or shift happening around ${dateKey} (or this week), and turn it into ONE crisp executive speaking prompt ("Topic of the Day").

Requirements:
- Make it thought-provoking, specific, and genuinely speakable in 60 or 90 seconds without reading notes.
- Give the speaker a clear angle (e.g., explain simply, take a stance, pitch a response, or evaluate trade-offs).
- Avoid dry trivia or generic prompts like "Explain DNS".${excludeBlock}

Return ONLY a raw JSON object with this exact shape (no markdown commentary):
{
  "topics": [
    {
      "title": "Short punchy headline (5-10 words)",
      "description": "1-2 clear sentences telling the speaker what to explain or argue.",
      "domain": "ONE uppercase word such as SCIENCE, TECH, WORLD, ECONOMICS, SOCIETY, POLICY, CULTURE, or LEADERSHIP",
      "targetSec": 60,
      "whyNow": "One concise sentence on why this topic matters right now (grounded in today's news or recent developments)."
    }
  ]
}`
        : `Today's date is ${dateKey}. Use Google Search to discover fresh, current angles and combine them with timeless high-leverage speaking challenges to generate ${count} distinct, original speaking prompt(s).

${domainLine}
Random exploration seed: ${Math.random().toString(36).slice(2, 10)}-${Date.now() % 100000}

Requirements:
- Each prompt must be crisp, specific, and speakable in 60 or 90 seconds.
- Vary the speaking formats (analogies, investor pitches, ethical trade-offs, system explainers, executive briefs, counterfactuals, debate stances).
- Avoid cliches and keep each prompt distinct in both subject and format.${excludeBlock}

Return ONLY a raw JSON object with this exact shape (no markdown commentary):
{
  "topics": [
    {
      "title": "Short punchy headline (5-10 words)",
      "description": "1-2 clear sentences telling the speaker what to cover or argue.",
      "domain": "ONE uppercase word such as TECH, SCIENCE, BUSINESS, SOCIETY, WORLD, IDEAS, CULTURE, or LEADERSHIP",
      "targetSec": 60,
      "whyNow": "Optional short phrase explaining what inspired this prompt today or the speaking skill it sharpens."
    }
  ]
}`;

    const fallbackPrompt = prompt
      .replace(
        'Use Google Search to find one fascinating, timely, real-world story, debate, breakthrough, or shift happening around',
        'Draw on your knowledge of fascinating, evergreen and modern real-world debates, breakthroughs, and shifts relevant around'
      )
      .replace(
        'Use Google Search to discover fresh, current angles and combine them with timeless high-leverage speaking challenges to generate',
        'Combine modern real-world angles with timeless high-leverage speaking challenges to generate'
      );

    const isQuotaError = (err: unknown): boolean => {
      const e = err as { status?: number; body?: string; message?: string };
      const msg = `${e?.body || ''} ${e?.message || ''}`;
      return e?.status === 429 || msg.includes('RESOURCE_EXHAUSTED');
    };

    const runFlashFallback = async (): Promise<string> => {
      console.warn('Topics API: falling back to gemini-3.8-flash structured generation');
      const flashRes = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: fallbackPrompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              topics: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    description: { type: Type.STRING },
                    domain: { type: Type.STRING },
                    targetSec: { type: Type.NUMBER },
                    whyNow: { type: Type.STRING },
                  },
                  required: ['title', 'description', 'domain', 'targetSec'],
                },
              },
            },
            required: ['topics'],
          },
        },
      });
      return flashRes.text?.trim() || '';
    };

    const runHeliumUngrounded = async (): Promise<string> => {
      const interaction = await ai.interactions.create(
        {
          model: 'gemini-helium',
          input: fallbackPrompt,
          generation_config: {
            thinking_level: 'low',
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                topics: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      title: { type: 'string' },
                      description: { type: 'string' },
                      domain: { type: 'string' },
                      targetSec: { type: 'integer' },
                      whyNow: { type: 'string' },
                    },
                    required: ['title', 'description', 'domain', 'targetSec'],
                  },
                },
              },
              required: ['topics'],
            },
          },
          store: false,
        },
        { maxRetries: 0 }
      );
      return interaction.output_text?.trim() || '';
    };

    let outputText = '';
    let sources: TopicSource[] = [];
    const groundingOnCooldown =
      typeof globalForTopics.__topicsGroundingCooldownUntil === 'number' &&
      Date.now() < globalForTopics.__topicsGroundingCooldownUntil;

    if (!groundingOnCooldown) {
      try {
        const interaction = await ai.interactions.create(
          {
            model: 'gemini-helium',
            input: prompt,
            tools: [{ type: 'google_search' }],
            generation_config: {
              thinking_level: 'low',
            },
            store: false,
          },
          { maxRetries: 0 }
        );
        outputText = interaction.output_text?.trim() || '';
        sources = extractSources(interaction.steps);
      } catch (searchErr) {
        if (!isQuotaError(searchErr)) throw searchErr;
        globalForTopics.__topicsGroundingCooldownUntil = Date.now() + GROUNDING_COOLDOWN_MS;
        console.warn('Topics API: google_search grounding hit 429; cooling down for 10m');
      }
    }

    if (!outputText) {
      try {
        outputText = await runHeliumUngrounded();
      } catch (heliumErr) {
        if (!isQuotaError(heliumErr)) throw heliumErr;
        outputText = await runFlashFallback();
      }
    }

    if (!outputText) {
      return NextResponse.json(
        { error: 'Empty response received while discovering topics.' },
        { status: 502 }
      );
    }

    const parsed = extractJsonObject(outputText);
    const rawList = Array.isArray(parsed?.topics) ? parsed.topics : parsed ? [parsed] : [];

    const topics = rawList
      .map((item, idx) => toGeneratedTopic(item, dateKey, mode === 'daily', sources, idx))
      .filter((t): t is GeneratedTopic => t !== null)
      .slice(0, count);

    if (topics.length === 0) {
      console.error('Failed to parse topics JSON from Gemini:', outputText);
      return NextResponse.json(
        { error: 'Could not parse new speaking topics. Please try again.' },
        { status: 502 }
      );
    }

    if (mode === 'daily') {
      dailyTopicCache.set(dateKey, topics[0]);
      // Trim cache to recent days to prevent unbounded memory growth
      if (dailyTopicCache.size > 14) {
        const oldestKey = dailyTopicCache.keys().next().value;
        if (oldestKey) dailyTopicCache.delete(oldestKey);
      }
    }

    return NextResponse.json({
      topic: topics[0],
      topics,
      cached: false,
    });
  } catch (err) {
    const apiErr = err as { status?: number; body?: string; message?: string };
    const detail = `${apiErr?.body || ''} ${apiErr?.message || ''}`;

    if (detail.includes('API_KEY_INVALID') || detail.includes('API key not valid')) {
      console.warn('Topics API: invalid API key (400 API_KEY_INVALID)');
      return NextResponse.json(
        {
          error:
            'The configured API_KEY is invalid. Please check or select a valid key in Settings > Secrets.',
        },
        { status: 500 }
      );
    }

    if (apiErr?.status === 403 || detail.includes('PERMISSION_DENIED')) {
      console.warn('Topics API: permission denied (403 PERMISSION_DENIED)');
      return NextResponse.json(
        {
          error:
            'The configured API_KEY does not have permission for this request. Please check your key in Settings > Secrets.',
        },
        { status: 403 }
      );
    }

    if (apiErr?.status === 429 || detail.includes('RESOURCE_EXHAUSTED')) {
      console.warn('Topics API: rate limit reached (429 RESOURCE_EXHAUSTED)');
      return NextResponse.json(
        {
          error:
            'Rate limit reached with the topic discovery service. Please wait a moment and retry.',
        },
        { status: 429 }
      );
    }

    console.error('Topics API Error:', apiErr?.status ?? 'unknown', (apiErr?.message || 'Unknown error').slice(0, 200));
    return NextResponse.json(
      { error: 'Unable to find new topics right now. Please try again.' },
      { status: 500 }
    );
  }
}
