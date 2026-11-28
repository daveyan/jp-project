// Persistent localStorage state for PeraPera (zero-guilt, zero-backlog).

export const STORAGE_KEY = 'perapera.state.v1';

const DEFAULT_STATE = {
  v: 1,
  lastExportedAt: 0,
  completed: {}, // { [sceneId]: { count: number, lastAt: number } }
  vault: [],     // [{ id, surface, reading, meaning, nuance, sceneId, sceneTitle, savedAt }]
  customScenes: [], // On-demand AI-generated scenes (Phase 3)
  settings: {
    furi: true,
    rate: 1.0,
    voiceURI: '',
    vibesAudioFirst: true,
    theme: 'auto', // 'auto' | 'light' | 'dark'
    level: 'N4'    // 'N5' | 'N4' | 'N3'
  }
};

let state = loadState();

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export function normalize(raw) {
  const base = clone(DEFAULT_STATE);
  if (!raw || typeof raw !== 'object') return base;

  const exportedAt = Number(raw.lastExportedAt);
  if (exportedAt > 0 && Number.isFinite(exportedAt)) {
    base.lastExportedAt = exportedAt;
  }

  if (raw.completed && typeof raw.completed === 'object' && !Array.isArray(raw.completed)) {
    for (const [id, entry] of Object.entries(raw.completed)) {
      if (entry && typeof entry === 'object') {
        base.completed[String(id)] = {
          count: Math.max(1, Math.floor(Number(entry.count) || 1)),
          lastAt: Number(entry.lastAt) || Date.now()
        };
      }
    }
  }

  if (Array.isArray(raw.vault)) {
    const seen = new Set();
    for (const item of raw.vault) {
      if (!item || typeof item !== 'object' || !item.surface || !item.meaning) continue;
      const surface = String(item.surface);
      const reading = String(item.reading || '');
      const id = item.id ? String(item.id) : vaultKey(surface, reading);
      if (seen.has(id)) continue;
      seen.add(id);
      base.vault.push({
        id,
        surface,
        reading,
        meaning: String(item.meaning),
        nuance: String(item.nuance || ''),
        sceneId: String(item.sceneId || ''),
        sceneTitle: String(item.sceneTitle || ''),
        savedAt: Number(item.savedAt) || Date.now()
      });
    }
  }

  if (Array.isArray(raw.customScenes)) {
    const seenIds = new Set();
    for (const s of raw.customScenes) {
      if (!s || typeof s !== 'object' || !s.id || !s.title) continue;
      if (s.mode !== 'vibes' && s.mode !== 'speak') continue;
      const hasBody =
        s.mode === 'vibes'
          ? Array.isArray(s.lines) && s.lines.length > 0
          : Array.isArray(s.turns) && s.turns.length > 0;
      if (!hasBody) continue;
      const id = String(s.id);
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      base.customScenes.push({
        ...clone(s),
        id,
        status: 'live',
        isCustom: true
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
    if (['N5', 'N4', 'N3'].includes(raw.settings.level)) {
      base.settings.level = raw.settings.level;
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

export function reloadState() {
  state = loadState();
  return state;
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

export function markExported(at = Date.now()) {
  state.lastExportedAt = at;
  saveState();
}

export function buildBackupPayload() {
  return {
    app: 'perapera',
    schema: 1,
    exportedAt: new Date().toISOString(),
    data: {
      vault: clone(state.vault),
      completed: clone(state.completed),
      customScenes: clone(state.customScenes)
    }
  };
}

/**
 * Merge normalized imported data into the current state without touching device settings.
 * Returns `{ totalPhrases, newPhrases, scenesMerged, customMerged }`.
 */
export function mergeBackupData(rawData) {
  const incoming = normalize(rawData);

  // Merge Vault by id (newer savedAt wins)
  const byId = new Map();
  for (const item of state.vault) {
    byId.set(item.id, item);
  }
  let newPhrases = 0;
  for (const item of incoming.vault) {
    const prev = byId.get(item.id);
    if (!prev) {
      byId.set(item.id, item);
      newPhrases++;
    } else if (item.savedAt > prev.savedAt) {
      byId.set(item.id, item);
    }
  }
  state.vault = [...byId.values()].sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));

  // Merge completed scenes (larger count, newer lastAt)
  let scenesMerged = 0;
  for (const [sceneId, entry] of Object.entries(incoming.completed)) {
    const prev = state.completed[sceneId];
    if (!prev) {
      state.completed[sceneId] = { count: entry.count, lastAt: entry.lastAt };
      scenesMerged++;
    } else {
      const nextCount = Math.max(prev.count, entry.count);
      const nextLastAt = Math.max(prev.lastAt, entry.lastAt);
      if (nextCount !== prev.count || nextLastAt !== prev.lastAt) {
        state.completed[sceneId] = { count: nextCount, lastAt: nextLastAt };
        scenesMerged++;
      }
    }
  }

  // Merge custom scenes by id (preserve existing, add new)
  const existingCustom = new Set(state.customScenes.map(s => s.id));
  let customMerged = 0;
  for (const cs of incoming.customScenes) {
    if (!existingCustom.has(cs.id)) {
      state.customScenes.push(cs);
      existingCustom.add(cs.id);
      customMerged++;
    }
  }

  saveState();
  return {
    totalPhrases: incoming.vault.length,
    newPhrases,
    scenesMerged,
    customMerged
  };
}

export function addCustomScene(scene) {
  state.customScenes = [scene, ...state.customScenes.filter(s => s.id !== scene.id)];
  saveState();
  return scene;
}

export function deleteCustomScene(id) {
  state.customScenes = state.customScenes.filter(s => s.id !== id);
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

const LEVEL_NUM = { N5: 1, N4: 2, N3: 3, N2: 4 };

function levelDistanceRank(sceneLevel, targetLevel) {
  const s = LEVEL_NUM[sceneLevel] ?? 2;
  const t = LEVEL_NUM[targetLevel] ?? 2;
  const diff = s - t;
  if (diff === 0) return 0;   // exact match
  if (diff === -1) return 1;  // one level easier (keeps N5 coming back)
  if (diff === 1) return 2;   // one level harder
  return 3;
}

export function pickTodaysScene(scenes) {
  if (!scenes.length) return null;
  const targetLevel = state.settings.level || 'N4';
  const catRank = { japan: 0, watches: 1, vtuber: 2 };

  const sorted = [...scenes].sort((a, b) => {
    const la = levelDistanceRank(a.level, targetLevel);
    const lb = levelDistanceRank(b.level, targetLevel);
    if (la !== lb) return la - lb;
    const ca = catRank[a.category] ?? 3;
    const cb = catRank[b.category] ?? 3;
    if (ca !== cb) return ca - cb;
    if (a.mode !== b.mode) return a.mode === 'speak' ? -1 : 1;
    return 0;
  });

  const fresh = sorted.find(s => !state.completed[s.id]);
  if (fresh) return fresh;
  return [...sorted].sort((a, b) => {
    const ta = state.completed[a.id]?.lastAt || 0;
    const tb = state.completed[b.id]?.lastAt || 0;
    return ta - tb;
  })[0];
}
