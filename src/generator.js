// On-demand AI Scene Generator (Phase 3 — BYOK Gemini 3.8 Flash).
// API key is stored strictly in localStorage on this device and never exported in backups.

import { toPlain } from './jp.js';

const KEY_STORAGE = 'perapera.geminiKey';
const MODEL_STORAGE = 'perapera.geminiModel';
export const DEFAULT_MODEL = 'gemini-3.8-flash';

const LEVEL_ORDER = { N5: 1, N4: 2, N3: 3 };
const VIBE_TAGS = {
  japan: 'Japan Talk',
  watches: 'Watch Talk',
  vtuber: 'VTuber Talk'
};

export function getGeminiKey() {
  try {
    return localStorage.getItem(KEY_STORAGE) || '';
  } catch {
    return '';
  }
}

export function setGeminiKey(key) {
  try {
    const trimmed = String(key || '').trim();
    if (trimmed) localStorage.setItem(KEY_STORAGE, trimmed);
    else localStorage.removeItem(KEY_STORAGE);
  } catch {
    // Ignore storage errors
  }
}

export function getGeminiModel() {
  try {
    return localStorage.getItem(MODEL_STORAGE) || DEFAULT_MODEL;
  } catch {
    return DEFAULT_MODEL;
  }
}

export function setGeminiModel(model) {
  try {
    const trimmed = String(model || '').trim();
    if (trimmed && trimmed !== DEFAULT_MODEL) localStorage.setItem(MODEL_STORAGE, trimmed);
    else localStorage.removeItem(MODEL_STORAGE);
  } catch {
    // Ignore
  }
}

function buildPrompt({ topic, mode, category, level, patterns }) {
  const maxLv = LEVEL_ORDER[level] || 2;
  const eligible = (patterns || [])
    .filter(p => (LEVEL_ORDER[p.level] || 9) <= maxLv)
    .map(p => `${p.id} (${p.label}, ${p.level})`)
    .slice(0, 40)
    .join(', ');

  const registerNote =
    mode === 'speak'
      ? 'Shop staff/strangers use polite Japanese; friends/collectors use casual Japanese. Keep each speaker consistent.'
      : 'Friends, watch collectors, and streamers use natural casual spoken Japanese.';

  const schemaNote =
    mode === 'vibes'
      ? `{
  "title": "Short engaging English title",
  "subtitle": "One-sentence subtitle",
  "context": "1-sentence scene setup in English",
  "patterns": ["2 to 4 pattern ids from the allowed list"],
  "lines": [
    {
      "speaker": "Speaker name (e.g. Takumi, Haruto, Kenji, Yuki, Mika, Sora)",
      "jp": "Natural Japanese with EVERY kanji wrapped in {漢字|よみ} (kanji only inside braces, never kana!)",
      "en": "Natural English translation",
      "breakdown": [
        {
          "surface": "Exact substring from plain jp (without ruby markup)",
          "reading": "hiragana reading",
          "meaning": "concise English meaning",
          "nuance": "1 short sentence; for contractions name the textbook base form",
          "pattern": "optional pattern id from allowed list"
        }
      ]
    }
  ]
}
Write exactly 5 punchy lines with 2 breakdowns per line (no overlapping surfaces on the same line).`
      : `{
  "title": "Short engaging English title",
  "subtitle": "One-sentence subtitle",
  "context": "1-sentence scene setup in English",
  "patterns": ["2 to 4 pattern ids from the allowed list"],
  "turns": [
    {
      "speaker": "Local speaker role (e.g. Counter Regular, Boutique Staff, Fellow Fan)",
      "promptJp": "Natural Japanese with EVERY kanji wrapped in {漢字|よみ} (kanji only inside braces!)",
      "promptEn": "Natural English translation",
      "promptBreakdown": [
        { "surface": "exact plain substring", "reading": "hiragana", "meaning": "...", "nuance": "...", "pattern": "optional id" }
      ],
      "replies": [
        {
          "id": "r-1a",
          "style": "Short style label",
          "tone": "Sweet Spot | Polite | Casual | Casual-Polite",
          "jp": "Natural Japanese with EVERY kanji wrapped in {漢字|よみ}",
          "en": "Natural English translation",
          "nuance": "1 short sentence explaining why this reply works",
          "breakdown": [
            { "surface": "exact plain substring", "reading": "hiragana", "meaning": "...", "nuance": "...", "pattern": "optional id" }
          ]
        }
      ]
    }
  ]
}
Write 2 turns, each with exactly 2 distinct natural replies (unique ids r-1a, r-1b, r-2a, r-2b) and 1-2 breakdowns per prompt/reply.`;

  return `You are creating a short 2-minute spoken Japanese scene for PeraPera.
Topic: ${topic}
Mode: ${mode}
Category: ${category}
Target JLPT level: ${level} (keep grammar and vocabulary natural and accessible for ${level}).
Register: ${registerNote}
Allowed pattern IDs: ${eligible}

Critical markup rules:
1. Wrap EVERY kanji character in {漢字|よみ} with ONLY kanji before | and hiragana after |. Example: {時計|とけい}, {食|た}べる, {気持|きも}ち. Never include kana inside the base!
2. Every breakdown "surface" MUST appear verbatim in the plain Japanese text (with ruby removed) of that exact line/prompt/reply, and breakdowns on the same line must not overlap.
3. Every ID listed in top-level "patterns" MUST appear as "pattern" on at least one breakdown.

Return ONLY valid JSON matching this schema:
${schemaNote}`;
}

function sanitizeBreakdowns(list, jp, validPatternIds) {
  const plain = toPlain(jp);
  if (!Array.isArray(list)) return [];
  const clean = [];
  for (const b of list) {
    if (!b || typeof b !== 'object' || !b.surface || !b.meaning) continue;
    const surface = String(b.surface).trim();
    if (!surface || !plain.includes(surface)) continue;
    const item = {
      surface,
      reading: String(b.reading || surface),
      meaning: String(b.meaning),
      nuance: String(b.nuance || '')
    };
    if (b.pattern && validPatternIds.has(String(b.pattern))) {
      item.pattern = String(b.pattern);
    }
    clean.push(item);
  }
  return clean;
}

export function sanitizeCustomScene(raw, { mode, category, level, validPatternIds }) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Model did not return a JSON object.');
  }

  const safeMode = mode === 'speak' ? 'speak' : 'vibes';
  const safeCat = ['japan', 'watches', 'vtuber'].includes(category) ? category : 'japan';
  const safeLevel = ['N5', 'N4', 'N3'].includes(level) ? level : 'N4';
  const usedPatterns = new Set();

  const scene = {
    id: `custom-${Date.now()}`,
    mode: safeMode,
    category: safeCat,
    vibeTag: `${VIBE_TAGS[safeCat]} · Custom`,
    title: String(raw.title || 'Custom Scene').slice(0, 80),
    subtitle: String(raw.subtitle || 'Generated on demand for your practice').slice(0, 140),
    minutes: safeMode === 'speak' ? 3 : 2,
    level: safeLevel,
    status: 'live',
    isCustom: true,
    context: String(raw.context || 'Custom generated Japanese conversation.').slice(0, 260),
    patterns: []
  };

  if (safeMode === 'vibes') {
    const rawLines = Array.isArray(raw.lines) ? raw.lines : [];
    const lines = rawLines
      .filter(l => l && l.jp && l.en)
      .slice(0, 12)
      .map(l => {
        const bd = sanitizeBreakdowns(l.breakdown, l.jp, validPatternIds);
        bd.forEach(b => b.pattern && usedPatterns.add(b.pattern));
        return {
          speaker: String(l.speaker || 'Speaker').slice(0, 30),
          jp: String(l.jp),
          en: String(l.en),
          breakdown: bd
        };
      });
    if (!lines.length) throw new Error('Generated scene had no valid lines.');
    scene.lines = lines;
  } else {
    const rawTurns = Array.isArray(raw.turns) ? raw.turns : [];
    const turns = rawTurns
      .filter(t => t && t.promptJp && t.promptEn && Array.isArray(t.replies) && t.replies.length >= 1)
      .slice(0, 5)
      .map((t, ti) => {
        const pbd = sanitizeBreakdowns(t.promptBreakdown, t.promptJp, validPatternIds);
        pbd.forEach(b => b.pattern && usedPatterns.add(b.pattern));
        const replies = t.replies
          .filter(r => r && r.jp && r.en)
          .slice(0, 3)
          .map((r, ri) => {
            const rbd = sanitizeBreakdowns(r.breakdown, r.jp, validPatternIds);
            rbd.forEach(b => b.pattern && usedPatterns.add(b.pattern));
            return {
              id: `c-${ti}-${ri}`,
              style: String(r.style || `Option ${ri + 1}`).slice(0, 40),
              tone: String(r.tone || 'Sweet Spot').slice(0, 24),
              jp: String(r.jp),
              en: String(r.en),
              nuance: String(r.nuance || ''),
              breakdown: rbd
            };
          });
        return {
          speaker: String(t.speaker || 'Local').slice(0, 30),
          promptJp: String(t.promptJp),
          promptEn: String(t.promptEn),
          promptBreakdown: pbd,
          replies
        };
      })
      .filter(t => t.replies.length >= 1);
    if (!turns.length) throw new Error('Generated roleplay had no valid turns.');
    scene.turns = turns;
  }

  scene.patterns = [...usedPatterns].slice(0, 5);
  return scene;
}

export async function generateCustomScene({ topic, mode, category, level, patterns }) {
  const apiKey = getGeminiKey();
  if (!apiKey) {
    throw new Error('Paste your Gemini API key first (stored only on this device).');
  }
  const cleanTopic = String(topic || '').trim();
  if (!cleanTopic) {
    throw new Error('Enter a topic or scenario first.');
  }

  const model = getGeminiModel();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const prompt = buildPrompt({ topic: cleanTopic, mode, category, level, patterns });

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.8
      }
    })
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      if (errJson?.error?.message) detail = errJson.error.message;
    } catch {
      // Ignore parse errors
    }
    throw new Error(`Gemini API error: ${detail}`);
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  if (!text) throw new Error('Gemini returned an empty response.');

  // Strip optional markdown code fences just in case
  const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const parsed = JSON.parse(cleaned);
  const validPatternIds = new Set((patterns || []).map(p => p.id));

  return sanitizeCustomScene(parsed, { mode, category, level, validPatternIds });
}
