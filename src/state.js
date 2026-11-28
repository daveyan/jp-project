// Persistent localStorage state for PeraPera (zero-guilt, zero-backlog).

const STORAGE_KEY = 'perapera.state.v1';

const DEFAULT_STATE = {
  v: 1,
  completed: {}, // { [sceneId]: { count: number, lastAt: number } }
  vault: [],     // [{ id, surface, reading, meaning, nuance, sceneId, sceneTitle, savedAt }]
  settings: {
    furi: true,
    rate: 1.0,
    voiceURI: '',
    vibesAudioFirst: true,
    theme: 'auto' // 'auto' | 'light' | 'dark'
  }
};

let state = loadState();

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function normalize(raw) {
  const base = clone(DEFAULT_STATE);
  if (!raw || typeof raw !== 'object') return base;

  if (raw.completed && typeof raw.completed === 'object') {
    for (const [id, entry] of Object.entries(raw.completed)) {
      if (entry && typeof entry === 'object') {
        base.completed[id] = {
          count: Math.max(1, Number(entry.count) || 1),
          lastAt: Number(entry.lastAt) || Date.now()
        };
      }
    }
  }

  if (Array.isArray(raw.vault)) {
    const seen = new Set();
    for (const item of raw.vault) {
      if (!item || !item.surface || !item.meaning) continue;
      const id = item.id || vaultKey(item.surface, item.reading || '');
      if (seen.has(id)) continue;
      seen.add(id);
      base.vault.push({
        id,
        surface: String(item.surface),
        reading: String(item.reading || ''),
        meaning: String(item.meaning),
        nuance: String(item.nuance || ''),
        sceneId: String(item.sceneId || ''),
        sceneTitle: String(item.sceneTitle || ''),
        savedAt: Number(item.savedAt) || Date.now()
      });
    }
  }

  if (raw.settings && typeof raw.settings === 'object') {
    if (typeof raw.settings.furi === 'boolean') base.settings.furi = raw.settings.furi;
    const rate = Number(raw.settings.rate);
    if (rate >= 0.6 && rate <= 1.5) base.settings.rate = rate;
    if (typeof raw.settings.voiceURI === 'string') base.settings.voiceURI = raw.settings.voiceURI;
    if (typeof raw.settings.vibesAudioFirst === 'boolean') {
      base.settings.vibesAudioFirst = raw.settings.vibesAudioFirst;
    }
    if (['auto', 'light', 'dark'].includes(raw.settings.theme)) {
      base.settings.theme = raw.settings.theme;
    }
  }

  return base;
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? normalize(JSON.parse(raw)) : clone(DEFAULT_STATE);
  } catch {
    return clone(DEFAULT_STATE);
  }
}

export function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota / private mode errors gracefully.
  }
}

export function getState() {
  return state;
}

export function updateSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  saveState();
}

export function markSceneComplete(sceneId) {
  const prev = state.completed[sceneId];
  state.completed[sceneId] = {
    count: (prev ? prev.count : 0) + 1,
    lastAt: Date.now()
  };
  saveState();
}

export function isSceneCompleted(sceneId) {
  return Boolean(state.completed[sceneId]);
}

export function vaultKey(surface, reading = '') {
  return `${surface}::${reading}`;
}

export function isInVault(surface, reading = '') {
  const key = vaultKey(surface, reading);
  return state.vault.some(item => item.id === key);
}

export function toggleVaultItem({ surface, reading = '', meaning, nuance = '', sceneId = '', sceneTitle = '' }) {
  const id = vaultKey(surface, reading);
  const idx = state.vault.findIndex(item => item.id === id);
  if (idx >= 0) {
    state.vault.splice(idx, 1);
    saveState();
    return { saved: false, id };
  }
  state.vault.unshift({
    id,
    surface,
    reading,
    meaning,
    nuance,
    sceneId,
    sceneTitle,
    savedAt: Date.now()
  });
  saveState();
  return { saved: true, id };
}

export function removeVaultItem(id) {
  state.vault = state.vault.filter(item => item.id !== id);
  saveState();
}

export function pickTodaysScene(scenes) {
  if (!scenes.length) return null;
  // Prioritize everyday Japan Talk and Watch Talk scenes first, then VTuber scenes.
  const catRank = { japan: 0, watches: 1, vtuber: 2 };
  const sorted = [...scenes].sort((a, b) => {
    const ca = catRank[a.category] ?? 3;
    const cb = catRank[b.category] ?? 3;
    if (ca !== cb) return ca - cb;
    // Lead with Speak in Japan first for immediate everyday conversational value
    if (a.mode !== b.mode) return a.mode === 'speak' ? -1 : 1;
    return 0;
  });

  const fresh = sorted.find(s => !state.completed[s.id]);
  if (fresh) return fresh;
  // If all completed, recommend the one visited least recently.
  return [...sorted].sort((a, b) => {
    const ta = state.completed[a.id]?.lastAt || 0;
    const tb = state.completed[b.id]?.lastAt || 0;
    return ta - tb;
  })[0];
}
