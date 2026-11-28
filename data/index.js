async function loadJson(relPath) {
  const res = await fetch(new URL(relPath, import.meta.url));
  if (!res.ok) throw new Error(`Failed to load ${relPath} (${res.status})`);
  return res.json();
}

function showDraftsEnabled() {
  try {
    return typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('drafts') === '1';
  } catch {
    return false;
  }
}

let allScenes = [];
let patterns = [];
let loadError = null;

try {
  const [vibesScenes, speakScenes, patternList] = await Promise.all([
    loadJson('./vibes-scenes.json'),
    loadJson('./speak-scenes.json'),
    loadJson('./patterns.json')
  ]);
  allScenes = [...vibesScenes, ...speakScenes];
  patterns = patternList;
} catch (err) {
  loadError = err?.message || 'Unable to load scenes.';
}

const includeDrafts = showDraftsEnabled();
export const ALL_SCENES = allScenes;
export const SCENES = includeDrafts ? allScenes : allScenes.filter(s => s.status !== 'draft');
export const PATTERNS = patterns;
export const LOAD_ERROR = loadError;

const PATTERN_BY_ID = new Map(PATTERNS.map(p => [p.id, p]));

export const CATEGORIES = [
  { id: 'all', label: 'All Scenes' },
  { id: 'japan', label: 'Japan Trip' },
  { id: 'watches', label: 'Watches' },
  { id: 'core', label: 'Core 1000 Podcast' }
];

export function getSceneById(id) {
  return SCENES.find(s => s.id === id) || null;
}

export function getPatternById(id) {
  return PATTERN_BY_ID.get(id) || null;
}

/* ---------- Lazy Core 1000 Vocab & Pitch Links ---------- */

let vocabPromise = null;
let vocabLoaded = false;
let vocabById = new Map();
let vocabLinks = {};

export function loadVocab() {
  if (vocabPromise) return vocabPromise;
  vocabPromise = Promise.all([loadJson('./vocab.json'), loadJson('./vocab-links.json')])
    .then(([vocabList, linksObj]) => {
      vocabById = new Map((vocabList || []).map(v => [v.id, v]));
      vocabLinks = linksObj && typeof linksObj === 'object' ? linksObj : {};
      vocabLoaded = true;
      return true;
    })
    .catch(() => {
      vocabLoaded = false;
      vocabPromise = null;
      return false;
    });
  return vocabPromise;
}

export function isVocabLoaded() {
  return vocabLoaded;
}

export function getVocabById(id) {
  return vocabById.get(id) || null;
}

export function getVocabEntriesForText(plainText) {
  if (!vocabLoaded || !plainText) return [];
  const ids = vocabLinks[plainText];
  if (!Array.isArray(ids) || !ids.length) return [];
  const out = [];
  for (const id of ids) {
    const entry = vocabById.get(id);
    if (entry && Array.isArray(entry.accent) && entry.accent.length) {
      out.push(entry);
    }
  }
  return out;
}
