// POST /api/gameplan
// Receives the already-scheduled week and asks an AI model to write a short
// "how to approach today" game plan for each day. The AI key stays on the server.
// If no key is set, or the AI call fails, rule-based notes are returned instead.

import { createClient } from '@supabase/supabase-js';
import { fallbackNotes, weekForPrompt } from '../../../lib/notes';
import { DAY_NAMES } from '../../../lib/dates';

export const runtime = 'nodejs';
export const maxDuration = 60;

function pickProvider() {
  const model = process.env.AI_MODEL;
  if (process.env.GEMINI_API_KEY) return { name: 'gemini', key: process.env.GEMINI_API_KEY, model: model || 'gemini-flash-latest' };
  if (process.env.OPENAI_API_KEY) return { name: 'openai', key: process.env.OPENAI_API_KEY, model: model || 'gpt-5-mini' };
  if (process.env.ANTHROPIC_API_KEY) return { name: 'anthropic', key: process.env.ANTHROPIC_API_KEY, model: model || 'claude-haiku-5-5' };
  return null;
}

function buildPrompt(weekText, startDay) {
  return `You are FreeWeek, a friendly, practical planning coach for a busy college student.
Below is the student's week. All times are already scheduled; do not move anything or invent new tasks.

For each day from ${DAY_NAMES[startDay]} through Sunday, write a game plan of 2-3 short sentences (max 45 words) on how to approach that day:
- what to start with and when, using the real task names and times
- how to get through the busiest stretch
- when their free time starts, framed as something to enjoy
Tasks marked "very urgent" or "prioritize" should be called out first.
If a day's stress is High, add one specific tip to make it lighter. Keep the tone warm and direct, with no emojis.

Also write a 1-2 sentence overview of the whole week.

Return ONLY valid JSON in exactly this shape:
{"week": "overview", "days": ["Monday plan", "Tuesday plan", "Wednesday plan", "Thursday plan", "Friday plan", "Saturday plan", "Sunday plan"]}
Use "" for any day before ${DAY_NAMES[startDay]}.

THE WEEK:
${weekText}`;
}

async function callAI(provider, prompt) {
  const signal = AbortSignal.timeout(45000);
  if (provider.name === 'gemini') {
    // Low thinking: the default "thinking" can take close to a minute on busy days,
    // while low answers in about 4 seconds. Short coaching notes don't need deep reasoning.
    const send = (lowThinking = true) =>
      fetch(`https://generativelanguage.googleapis.com/v1beta/models/${provider.model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': provider.key },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.6,
            ...(lowThinking ? { thinkingConfig: { thinkingLevel: 'low' } } : {}),
          },
        }),
        signal,
      });
    let res = await send();
    // An older model set through AI_MODEL may not accept thinkingLevel: retry without it
    if (res.status === 400) res = await send(false);
    // "Model is experiencing high demand" / rate limit: these fail fast, so try once more
    if (res.status === 503 || res.status === 429) {
      await new Promise((r) => setTimeout(r, 1500));
      res = await send();
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || `Gemini error ${res.status}`);
    return (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  }
  if (provider.name === 'openai') {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${provider.key}` },
      body: JSON.stringify({
        model: provider.model,
        messages: [{ role: 'user', content: prompt }],
        response_format: { type: 'json_object' },
      }),
      signal,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || `OpenAI error ${res.status}`);
    return data.choices?.[0]?.message?.content || '';
  }
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': provider.key,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({ model: provider.model, max_tokens: 1500, messages: [{ role: 'user', content: prompt }] }),
    signal,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || `Anthropic error ${res.status}`);
  return (data.content || []).map((c) => c.text || '').join('');
}

function parseJSON(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('AI did not return JSON');
  return JSON.parse(text.slice(start, end + 1));
}

const clean = (v) => (typeof v === 'string' ? v.trim().slice(0, 600) : '');

// Keep only the fields we use, so odd input can't break anything
function sanitizeDays(days) {
  return days.slice(0, 7).map((d, i) => ({
    index: i,
    name: DAY_NAMES[i],
    items: (Array.isArray(d?.items) ? d.items : []).slice(0, 40).map((it) => ({
      kind: it?.kind === 'event' ? 'event' : 'task',
      title: String(it?.title || '').slice(0, 80),
      category: String(it?.category || 'other').slice(0, 20),
      start: Number(it?.start) || 0,
      end: Number(it?.end) || 0,
      urgency: [1, 2, 3, 4].includes(Number(it?.urgency)) ? Number(it.urgency) : undefined,
    })),
    busyMin: Number(d?.busyMin) || 0,
    freeMin: Number(d?.freeMin) || 0,
    stress: Number(d?.stress) || 0,
    stressLabel: ['Low', 'Medium', 'High'].includes(d?.stressLabel) ? d.stressLabel : 'Low',
    deadlines: (Array.isArray(d?.deadlines) ? d.deadlines : []).slice(0, 10).map((t) => String(t).slice(0, 80)),
  }));
}

export async function POST(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid request' }, { status: 400 });
  }
  if (!Array.isArray(body?.days) || body.days.length !== 7) {
    return Response.json({ error: 'Expected 7 days' }, { status: 400 });
  }

  // Only signed-in users may use the AI key
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (url && anon) {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) return Response.json({ error: 'Not signed in' }, { status: 401 });
    const sb = createClient(url, anon, { auth: { persistSession: false } });
    const { data, error } = await sb.auth.getUser(token);
    if (error || !data?.user) return Response.json({ error: 'Not signed in' }, { status: 401 });
  }

  const startDay = Math.max(0, Math.min(6, Number(body.startDay) || 0));
  const unscheduled = (Array.isArray(body.unscheduled) ? body.unscheduled : []).slice(0, 20).map((u) => ({ title: String(u?.title || '').slice(0, 80) }));
  const days = sanitizeDays(body.days);
  const fallback = { ...fallbackNotes({ days, startDay, unscheduled }), source: 'rules' };

  const provider = pickProvider();
  if (!provider) return Response.json(fallback);

  try {
    const weekText = weekForPrompt({ days, startDay, unscheduled, energyPeak: String(body.energyPeak || '') });
    const parsed = parseJSON(await callAI(provider, buildPrompt(weekText, startDay)));
    let aiDays = parsed.days;
    if (aiDays && !Array.isArray(aiDays) && typeof aiDays === 'object') aiDays = DAY_NAMES.map((n) => aiDays[n]);
    const out = {
      week: clean(parsed.week) || fallback.week,
      days: DAY_NAMES.map((_, i) => (i < startDay ? '' : clean(aiDays?.[i]) || fallback.days[i])),
      source: provider.name,
    };
    return Response.json(out);
  } catch (e) {
    console.error('AI game plan failed:', e?.message);
    return Response.json({ ...fallback, aiError: String(e?.message || e) });
  }
}
