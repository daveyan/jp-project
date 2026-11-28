import { SCENES, PATTERNS, LOAD_ERROR, getSceneById } from '../data/index.js';
import {
  STORAGE_KEY,
  getState,
  reloadState,
  updateSettings,
  markSceneComplete,
  markExported,
  buildBackupPayload,
  mergeBackupData,
  addCustomScene,
  deleteCustomScene,
  toggleVaultItem,
  removeVaultItem,
  pickTodaysScene
} from './state.js';
import {
  audioKeys,
  loadAudioManifest,
  getAllAudioUrls,
  getSceneAudioUrls,
  isAllAudioCached,
  prefetchAudioUrls,
  onVoicesReady,
  speakJa,
  playSequence,
  runShadowOnce
} from './audio.js';
import { startRecording, stopRecording, playRecording, hasRecording } from './mic.js';
import { generateCustomScene, setGeminiKey, setGeminiModel } from './generator.js';
import { esc, toPlain } from './jp.js';
import { ui, clearPlaybackState, initSceneState, showToast } from './ui.js';
import { createRouter } from './router.js';
import { shadowLabel } from './views/components.js';
import { renderHome } from './views/home.js';
import { renderScenes } from './views/scenes.js';
import { renderVibes, getVibesAudioItems } from './views/vibes.js';
import { renderSpeak } from './views/speak.js';
import { renderVault } from './views/vault.js';

const mainEl = document.getElementById('main');
const navEl = document.getElementById('nav');
const themeToggleEl = document.getElementById('theme-toggle');
const themeColorMeta = document.getElementById('theme-color-meta');

let deferredInstallPrompt = null;
let waitingSw = null;
let persistRequested = false;
let swReloading = false;

/* ---------- Theme ---------- */

function isDarkEffective(theme) {
  if (theme === 'dark') return true;
  if (theme === 'light') return false;
  return Boolean(
    typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
  );
}

function applyTheme() {
  const dark = isDarkEffective(getState().settings.theme || 'auto');
  const root = document.documentElement;
  if (root && root.dataset) {
    root.dataset.theme = dark ? 'dark' : 'light';
  }
  if (themeToggleEl) {
    themeToggleEl.textContent = dark ? '☀️' : '🌙';
    themeToggleEl.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
    themeToggleEl.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
  }
  if (themeColorMeta) {
    themeColorMeta.setAttribute('content', dark ? '#141311' : '#f6f4ef');
  }
}

/* ---------- Platform & Storage Helpers (Phases A3, B4, C4) ---------- */

function detectPlatform() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
  ui.isStandalone = Boolean(
    (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches) ||
      navigator.standalone === true
  );
  const ua = navigator.userAgent || '';
  ui.isIosSafari =
    /iP(hone|ad|od)/i.test(ua) && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua) && navigator.standalone === false;

  // Feature-detect file sharing for Android share sheet
  try {
    if (typeof navigator.canShare === 'function' && typeof File !== 'undefined') {
      const probe = new File(['{}'], 'probe.json', { type: 'application/json' });
      ui.canShareBackup = navigator.canShare({ files: [probe] });
    }
  } catch {
    ui.canShareBackup = false;
  }
}

async function refreshStorageInfo() {
  if (typeof navigator === 'undefined' || !navigator.storage) return;
  try {
    if (typeof navigator.storage.persisted === 'function') {
      ui.storagePersisted = Boolean(await navigator.storage.persisted());
    }
    if (typeof navigator.storage.estimate === 'function') {
      const est = await navigator.storage.estimate();
      if (est && Number.isFinite(est.usage)) {
        ui.storageEstimateMb = (est.usage / (1024 * 1024)).toFixed(1);
      }
    }
    if (ui.view === 'home' && ui.prefsOpen) render();
  } catch {
    // Ignore unsupported storage APIs
  }
}

async function requestPersistentStorageOnce() {
  if (persistRequested || ui.storagePersisted) return;
  persistRequested = true;
  try {
    if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
      const granted = await navigator.storage.persist();
      if (granted) {
        ui.storagePersisted = true;
        if (ui.view === 'home' && ui.prefsOpen) render();
      }
    }
  } catch {
    // Ignore
  }
}

function backupFileName() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `perapera-backup-${yyyy}-${mm}-${dd}.json`;
}

function makeBackupFile() {
  const payload = JSON.stringify(buildBackupPayload(), null, 2);
  const name = backupFileName();
  const blob = new Blob([payload], { type: 'application/json' });
  return { blob, name };
}

function exportBackupDownload() {
  try {
    const { blob, name } = makeBackupFile();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    markExported();
    showToast(`Saved ${name}`);
    render();
  } catch {
    showToast('Could not export backup.');
  }
}

async function shareBackupFile() {
  try {
    const { blob, name } = makeBackupFile();
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'PeraPera Backup' });
      markExported();
      showToast('Backup shared.');
      render();
      return;
    }
    exportBackupDownload();
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    exportBackupDownload();
  }
}

async function handleImportFile(inputEl) {
  const file = inputEl.files && inputEl.files[0];
  inputEl.value = '';
  if (!file) return;

  if (file.size > 1024 * 1024) {
    showToast('Backup file is too large (max 1 MB).');
    return;
  }

  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    showToast('That file isn’t valid JSON.');
    return;
  }

  if (!parsed || typeof parsed !== 'object' || parsed.app !== 'perapera') {
    showToast('Not a PeraPera backup file.');
    return;
  }

  if (parsed.schema !== 1) {
    showToast(`Unsupported backup version (${String(parsed.schema)}).`);
    return;
  }

  if (!parsed.data || typeof parsed.data !== 'object') {
    showToast('Backup file has no data.');
    return;
  }

  const { totalPhrases, newPhrases, scenesMerged, customMerged } = mergeBackupData(parsed.data);
  requestPersistentStorageOnce();
  if (totalPhrases > 0) {
    showToast(`Imported ${totalPhrases} ${totalPhrases === 1 ? 'phrase' : 'phrases'} (${newPhrases} new)`);
  } else if (customMerged > 0) {
    showToast(`Imported ${customMerged} custom ${customMerged === 1 ? 'scene' : 'scenes'}`);
  } else if (scenesMerged > 0) {
    showToast(`Imported progress for ${scenesMerged} ${scenesMerged === 1 ? 'scene' : 'scenes'}`);
  } else {
    showToast('Backup already up to date.');
  }
  render();
}

/* ---------- Idle Scene Audio Prefetch (Phase C4) ---------- */

function scheduleIdle(fn) {
  if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(fn, { timeout: 2000 });
  } else {
    setTimeout(fn, 600);
  }
}

function prefetchSceneAudio(scene) {
  const urls = getSceneAudioUrls(scene);
  if (!urls.length) return;
  scheduleIdle(() => {
    prefetchAudioUrls(urls, { concurrency: 2 }).then(() => refreshStorageInfo());
  });
}

/* ---------- Service Worker & Calm Update Flow (Phase C3) ---------- */

function maybeShowUpdateToast() {
  if (!waitingSw) return;
  if (ui.isPlayingFull || ui.isPlayingRadio || ui.isShufflingVault) {
    // Never interrupt active audio playback; wait for onDone.
    ui.updateWaiting = true;
    return;
  }
  ui.updateWaiting = true;
  showToast('New version ready', {
    actionLabel: 'Reload',
    persistent: true,
    onAction: () => {
      if (waitingSw) {
        waitingSw.postMessage({ type: 'SKIP_WAITING' });
      }
    }
  });
}

function registerServiceWorker() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const host = window.location?.hostname || '';
  const search = window.location?.search || '';
  const isLocal = host === 'localhost' || host === '127.0.0.1';
  if (isLocal && !search.includes('sw=1')) return;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (swReloading) return;
    swReloading = true;
    window.location.reload();
  });

  navigator.serviceWorker
    .register('./sw.js', { scope: './' })
    .then(reg => {
      if (reg.waiting) {
        waitingSw = reg.waiting;
        maybeShowUpdateToast();
      }
      reg.addEventListener('updatefound', () => {
        const installing = reg.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            waitingSw = installing;
            maybeShowUpdateToast();
          }
        });
      });
    })
    .catch(() => {
      // Ignore SW registration failure (e.g. insecure origin).
    });
}

/* ---------- Focus Restoration ---------- */

const FOCUS_ATTR_MAP = {
  idx: 'data-idx',
  id: 'data-id',
  val: 'data-val',
  tokKey: 'data-tok-key',
  replyId: 'data-reply-id',
  view: 'data-view',
  surface: 'data-surface',
  text: 'data-text',
  micKey: 'data-mic-key'
};

function buildFocusSelector(el) {
  const act = el.dataset?.act;
  if (!act) return null;
  const parts = [`[data-act="${CSS.escape(act)}"]`];
  for (const [k, attr] of Object.entries(FOCUS_ATTR_MAP)) {
    if (el.dataset[k] !== undefined) {
      parts.push(`[${attr}="${CSS.escape(el.dataset[k])}"]`);
    }
  }
  return parts.join('');
}

function captureFocus() {
  const active = document.activeElement;
  if (!active) return null;
  let rootKey = null;
  let rootEl = null;
  if (navEl && navEl.contains(active)) {
    rootKey = 'nav';
    rootEl = navEl;
  } else if (mainEl && mainEl.contains(active)) {
    rootKey = 'main';
    rootEl = mainEl;
  }
  if (!rootEl) return null;

  const selector = buildFocusSelector(active);
  if (!selector) return null;

  const matches = typeof rootEl.querySelectorAll === 'function' ? [...rootEl.querySelectorAll(selector)] : [];
  const matchIdx = Math.max(0, matches.indexOf(active));
  return { rootKey, selector, matchIdx };
}

function restoreFocus(desc) {
  if (!desc) return;
  const rootEl = desc.rootKey === 'nav' ? navEl : mainEl;
  if (!rootEl || typeof rootEl.querySelectorAll !== 'function') return;
  const matches = [...rootEl.querySelectorAll(desc.selector)];
  const el = matches[desc.matchIdx] || matches[0];
  if (el && typeof el.focus === 'function') {
    el.focus({ preventScroll: true });
  }
}

/* ---------- Render & Routing ---------- */

function getAllScenes() {
  const custom = getState().customScenes || [];
  return custom.length ? [...custom, ...SCENES] : SCENES;
}

function findSceneById(id) {
  if (!id) return null;
  const custom = (getState().customScenes || []).find(s => s.id === id);
  return custom || getSceneById(id);
}

function pickNextScene(currentId) {
  const others = getAllScenes().filter(s => s.id !== currentId);
  return pickTodaysScene(others) || others[0] || null;
}

function renderNav() {
  const state = getState();
  const vaultCount = state.vault.length;
  const activeTab = ui.view === 'scene' ? ui.prevListView : ui.view;

  navEl.innerHTML = [
    ['home', 'Home'],
    ['scenes', 'Scenes'],
    ['vault', vaultCount ? `Vault (${vaultCount})` : 'Vault']
  ]
    .map(
      ([id, label]) => `
      <button type="button" class="nav-btn${activeTab === id ? ' is-active' : ''}" data-act="nav" data-view="${id}" aria-current="${activeTab === id ? 'page' : 'false'}">
        ${label}
      </button>
    `
    )
    .join('');
}

function renderLoadError() {
  return `
    <section class="empty-soft center">
      <p><strong>Couldn’t load scenes.</strong></p>
      <p class="muted small">${esc(LOAD_ERROR)} Check your connection and try again.</p>
      <button type="button" class="btn primary sm" data-act="reloadPage">Retry</button>
    </section>
  `;
}

function render() {
  const savedFocus = typeof CSS !== 'undefined' && CSS.escape ? captureFocus() : null;
  renderNav();

  if (LOAD_ERROR) {
    mainEl.innerHTML = renderLoadError();
    return;
  }

  const allScenes = getAllScenes();

  if (ui.view === 'home') {
    mainEl.innerHTML = renderHome(allScenes, ui);
    const prefsEl = mainEl.querySelector('#prefs-card');
    if (prefsEl) {
      prefsEl.addEventListener('toggle', () => {
        ui.prefsOpen = prefsEl.open;
        if (prefsEl.open) refreshStorageInfo();
      });
    }
  } else if (ui.view === 'scenes') {
    mainEl.innerHTML = renderScenes(allScenes, ui);
    const genEl = mainEl.querySelector('#gen-card');
    if (genEl) {
      genEl.addEventListener('toggle', () => {
        ui.genOpen = genEl.open;
      });
    }
  } else if (ui.view === 'vault') {
    mainEl.innerHTML = renderVault(ui, allScenes);
  } else if (ui.view === 'scene') {
    const scene = findSceneById(ui.sceneId);
    if (!scene) {
      mainEl.innerHTML = renderHome(allScenes, ui);
    } else {
      const nextScene = pickNextScene(scene.id);
      mainEl.innerHTML =
        scene.mode === 'vibes'
          ? renderVibes(scene, ui, nextScene)
          : renderSpeak(scene, ui, nextScene);
    }
  }

  if (savedFocus) restoreFocus(savedFocus);
}

const router = createRouter(render, { onOpenScene: prefetchSceneAudio, getScene: findSceneById });

/* ---------- Shadowing ---------- */

function updateShadowDom(phaseInfo) {
  if (!ui.shadow) return;
  const prevPhase = ui.shadow.phase;
  ui.shadow = { ...ui.shadow, ...phaseInfo };

  if (phaseInfo.phase === 'done' && prevPhase !== 'done') {
    render();
    return;
  }

  const bar = document.querySelector('[data-shadow-bar]');
  if (!bar) {
    render();
    return;
  }
  const label = bar.querySelector('[data-shadow-label]');
  const fill = bar.querySelector('[data-shadow-fill]');
  const doneText = bar.dataset.doneText || undefined;
  if (label) label.textContent = shadowLabel(ui.shadow, doneText);
  if (fill) fill.style.width = `${Math.round((phaseInfo.progress || 0) * 100)}%`;
}

function startShadow(targetKey, plainText, audioKey = '') {
  if (ui.shadow && ui.shadow.targetKey === targetKey && ui.shadow.phase !== 'done') {
    clearPlaybackState();
    render();
    return;
  }
  clearPlaybackState();
  ui.shadow = { targetKey, phase: 'listen', progress: 0, remaining: 0 };
  render();

  const { rate, voiceURI } = getState().settings;
  runShadowOnce(plainText, {
    audioKey,
    rate,
    voiceURI,
    onPhase: info => {
      if (!ui.shadow || ui.shadow.targetKey !== targetKey) return;
      updateShadowDom(info);
    }
  });
}

function getCurrentScene() {
  return ui.sceneId ? findSceneById(ui.sceneId) : null;
}

/* ---------- Local Mic Check & Compare (Phase 2) ---------- */

let compareSeqToken = 0;

function toggleMicForKey(micKey) {
  if (ui.micRecordingKey === micKey) {
    stopRecording();
    return;
  }
  clearPlaybackState();
  startRecording(micKey, {
    onStart: key => {
      ui.micRecordingKey = key;
      render();
    },
    onStop: ({ targetKey, url }) => {
      if (ui.micRecordingKey === targetKey) {
        ui.micRecordingKey = null;
      }
      if (url) showToast('Recorded! Tap ▶ Play Me or ⇄ Compare.');
      render();
    },
    onError: msg => {
      ui.micRecordingKey = null;
      showToast(msg);
      render();
    }
  });
}

async function runCompareNativeThenMe(plainText, audioKey, micKey, { vibesIdx = -1 } = {}) {
  if (!hasRecording(micKey)) return;
  const myToken = ++compareSeqToken;
  clearPlaybackState();
  ui.isComparingMic = true;
  if (vibesIdx >= 0) ui.playingLineIdx = vibesIdx;
  render();

  const { rate, voiceURI } = getState().settings;
  const nativeRes = await speakJa(plainText, { audioKey, rate, voiceURI });
  if (myToken !== compareSeqToken || !ui.isComparingMic || nativeRes?.cancelled) {
    if (myToken === compareSeqToken) {
      ui.isComparingMic = false;
      ui.playingLineIdx = -1;
      render();
    }
    return;
  }

  await new Promise(r => setTimeout(r, 320));
  if (myToken !== compareSeqToken || !ui.isComparingMic) return;

  ui.micPlayingKey = micKey;
  render();
  await playRecording(micKey);
  if (myToken === compareSeqToken) {
    ui.micPlayingKey = null;
    ui.isComparingMic = false;
    ui.playingLineIdx = -1;
    render();
  }
}

function getActiveSpeakReply(scene) {
  const turn = scene.turns[ui.speak.turnIdx];
  if (!turn) return null;
  const chosenId = ui.speak.chosenByTurn[ui.speak.turnIdx];
  return turn.replies.find(r => r.id === chosenId) || turn.replies[0] || null;
}

/* ---------- Actions ---------- */

const ACTIONS = {
  /* ---- Navigation & Preferences ---- */
  nav: el => router.navigate(el.dataset.view || 'home'),
  openScene: el => router.openScene(el.dataset.id),
  backFromScene: () => router.navigate(ui.prevListView || 'home'),
  reloadPage: () => window.location.reload(),

  shuffleToday: () => {
    const all = getAllScenes();
    const current = ui.todayOverrideId || pickTodaysScene(all)?.id;
    const pool = all.filter(s => s.id !== current);
    if (pool.length) {
      ui.todayOverrideId = pool[Math.floor(Math.random() * pool.length)].id;
      render();
    }
  },

  setFuri: el => {
    updateSettings({ furi: el.dataset.val === '1' });
    render();
  },
  toggleFuri: () => {
    updateSettings({ furi: !getState().settings.furi });
    render();
  },
  setVibesFirst: el => {
    updateSettings({ vibesAudioFirst: el.dataset.val === '1' });
    render();
  },
  setRate: el => {
    updateSettings({ rate: Number(el.dataset.val) || 1.0 });
    render();
  },
  setLevel: el => {
    const val = el.dataset.val;
    if (!['N5', 'N4', 'N3'].includes(val)) return;
    updateSettings({ level: val });
    ui.todayOverrideId = null;
    render();
  },
  toggleTheme: () => {
    const darkNow = isDarkEffective(getState().settings.theme || 'auto');
    updateSettings({ theme: darkNow ? 'light' : 'dark' });
    applyTheme();
  },
  filterCat: el => {
    ui.categoryFilter = el.dataset.val || 'all';
    render();
  },
  filterMode: el => {
    ui.modeFilter = el.dataset.val || 'all';
    render();
  },
  filterPattern: el => {
    ui.patternFilter = el.dataset.val || null;
    ui.categoryFilter = 'all';
    ui.modeFilter = 'all';
    router.navigate('scenes');
  },
  clearPatternFilter: () => {
    ui.patternFilter = null;
    render();
  },

  /* ---- Backup, Offline & Install ---- */
  exportBackup: () => exportBackupDownload(),
  shareBackup: () => shareBackupFile(),
  installApp: async () => {
    if (!deferredInstallPrompt) return;
    try {
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice && choice.outcome === 'accepted') {
        ui.canInstall = false;
        deferredInstallPrompt = null;
        render();
      }
    } catch {
      // Ignore prompt errors
    }
  },
  saveOfflineAudio: async () => {
    if (ui.offlineStatus === 'downloading') return;
    const urls = getAllAudioUrls();
    if (!urls.length) return;
    ui.offlineStatus = 'downloading';
    ui.offlineProgress = 0;
    render();

    const { failed } = await prefetchAudioUrls(urls, {
      concurrency: 4,
      onProgress: p => {
        ui.offlineProgress = p;
        const fill = document.querySelector('.offline-fill');
        const track = document.querySelector('.offline-track');
        if (fill) fill.style.width = `${Math.round(p * 100)}%`;
        if (track) track.setAttribute('aria-valuenow', String(Math.round(p * 100)));
      }
    });

    ui.offlineStatus = failed === 0 ? 'saved' : 'idle';
    await refreshStorageInfo();
    showToast(failed === 0 ? 'All audio saved for offline ✓' : 'Some clips couldn’t be cached — try again when online.');
    render();
  },

  /* ---- Shared Audio & Breakdowns ---- */
  speakText: el => {
    const { rate, voiceURI } = getState().settings;
    clearPlaybackState();
    speakJa(el.dataset.text || '', { rate, voiceURI });
  },
  stopAudio: () => {
    compareSeqToken++;
    clearPlaybackState();
    render();
    if (ui.updateWaiting) maybeShowUpdateToast();
  },
  inspectToken: (el, event) => {
    event.stopPropagation();
    const key = el.dataset.tokKey;
    ui.activeTokenKey = ui.activeTokenKey === key ? null : key;
    render();
  },
  closeBreakdown: (_el, event) => {
    event.stopPropagation();
    ui.activeTokenKey = null;
    render();
  },

  /* ---- Vault ---- */
  toggleVaultToken: (el, event) => {
    event.stopPropagation();
    const res = toggleVaultItem({
      surface: el.dataset.surface,
      reading: el.dataset.reading || '',
      meaning: el.dataset.meaning,
      nuance: el.dataset.nuance || '',
      sceneId: el.dataset.sceneId || '',
      sceneTitle: el.dataset.sceneTitle || ''
    });
    if (res.saved) requestPersistentStorageOnce();
    showToast(res.saved ? `Saved "${el.dataset.surface}" to Vault` : 'Removed from Vault');
    render();
  },
  removeVault: el => {
    removeVaultItem(el.dataset.id);
    showToast('Removed from Vault');
    render();
  },
  shuffleVault: () => {
    const state = getState();
    const items = state.vault;
    if (!items.length) return;
    clearPlaybackState();
    ui.isShufflingVault = true;
    render();

    const { rate, voiceURI } = state.settings;
    playSequence(
      items.map(x => ({ text: x.surface, audioKey: audioKeys.textKey(x.surface) })),
      {
        rate,
        voiceURI,
        pauseMs: 1100,
        media: {
          title: 'Phrase Vault — Audio Shuffle',
          artist: 'PeraPera',
          onStop: () => {
            clearPlaybackState();
            render();
            if (ui.updateWaiting) maybeShowUpdateToast();
          }
        },
        onIndex: idx => {
          ui.playingVaultIdx = idx;
          render();
        },
        onDone: ({ error } = {}) => {
          ui.isShufflingVault = false;
          ui.playingVaultIdx = -1;
          if (error) showToast('Audio playback unavailable');
          render();
          if (ui.updateWaiting) maybeShowUpdateToast();
        }
      }
    );
  },

  /* ---- Mode 1: Vibes & Background Radio ---- */
  toggleVibesLoop: () => {
    ui.vibesLoop = !ui.vibesLoop;
    render();
  },
  playRadio: () => {
    const cat = ui.categoryFilter || 'all';
    const patId = ui.patternFilter || null;
    const radioScenes = getAllScenes().filter(
      s =>
        s.mode === 'vibes' &&
        (cat === 'all' || s.category === cat) &&
        (!patId || (s.patterns || []).includes(patId))
    );
    if (!radioScenes.length) return;

    const queue = [];
    for (const s of radioScenes) {
      s.lines.forEach((line, idx) => {
        queue.push({
          text: toPlain(line.jp),
          audioKey: audioKeys.lineKey(s.id, idx),
          pauseAfterMs: idx === s.lines.length - 1 ? 1500 : 420,
          mediaTitle: s.title,
          mediaArtist: `${s.vibeTag} · Radio`,
          sceneId: s.id,
          sceneTitle: s.title,
          lineNum: idx + 1,
          lineTotal: s.lines.length
        });
      });
    }

    const { rate, voiceURI } = getState().settings;
    clearPlaybackState();
    ui.isPlayingRadio = true;
    ui.radioSceneId = queue[0].sceneId;
    ui.radioSceneTitle = queue[0].sceneTitle;
    ui.radioLineNum = 1;
    ui.radioLineTotal = queue[0].lineTotal;
    render();

    playSequence(queue, {
      rate,
      voiceURI,
      pauseMs: 420,
      loopPauseMs: 1500,
      shouldLoop: true,
      media: {
        title: queue[0].sceneTitle,
        artist: `${radioScenes[0].vibeTag} · Radio`,
        onStop: () => {
          clearPlaybackState();
          render();
          if (ui.updateWaiting) maybeShowUpdateToast();
        }
      },
      onIndex: qIdx => {
        const cur = queue[qIdx];
        if (!cur) return;
        ui.radioSceneId = cur.sceneId;
        ui.radioSceneTitle = cur.sceneTitle;
        ui.radioLineNum = cur.lineNum;
        ui.radioLineTotal = cur.lineTotal;
        if (ui.view === 'scenes') render();
      },
      onDone: ({ error } = {}) => {
        ui.isPlayingRadio = false;
        ui.radioSceneId = null;
        ui.radioSceneTitle = '';
        if (error) showToast('Audio playback unavailable');
        render();
        if (ui.updateWaiting) maybeShowUpdateToast();
      }
    });
  },
  playFullVibes: () => {
    const scene = getCurrentScene();
    if (!scene || scene.mode !== 'vibes') return;
    const { rate, voiceURI } = getState().settings;
    clearPlaybackState();
    ui.isPlayingFull = true;
    render();

    playSequence(getVibesAudioItems(scene), {
      rate,
      voiceURI,
      pauseMs: 420,
      loopPauseMs: 1300,
      shouldLoop: () => ui.vibesLoop,
      media: {
        title: scene.title,
        artist: `${scene.vibeTag} · PeraPera`,
        onStop: () => {
          clearPlaybackState();
          render();
          if (ui.updateWaiting) maybeShowUpdateToast();
        }
      },
      onIndex: idx => {
        ui.playingLineIdx = idx;
        render();
      },
      onDone: ({ error } = {}) => {
        ui.isPlayingFull = false;
        ui.playingLineIdx = -1;
        if (error) showToast('Audio playback unavailable');
        render();
        if (ui.updateWaiting) maybeShowUpdateToast();
      }
    });
  },
  playVibesLine: el => {
    const scene = getCurrentScene();
    if (!scene || scene.mode !== 'vibes') return;
    const idx = Number(el.dataset.idx);
    const line = scene.lines[idx];
    if (!line) return;
    const { rate, voiceURI } = getState().settings;
    clearPlaybackState();
    ui.playingLineIdx = idx;
    render();
    speakJa(toPlain(line.jp), {
      audioKey: audioKeys.lineKey(scene.id, idx),
      rate,
      voiceURI
    }).then(() => {
      if (ui.playingLineIdx === idx) {
        ui.playingLineIdx = -1;
        render();
      }
    });
  },
  shadowVibesLine: el => {
    const scene = getCurrentScene();
    if (!scene || scene.mode !== 'vibes') return;
    const idx = Number(el.dataset.idx);
    const line = scene.lines[idx];
    if (!line) return;
    ui.vibes.revealedJp.add(idx);
    startShadow(`v:${idx}`, toPlain(line.jp), audioKeys.lineKey(scene.id, idx));
  },
  revealVibesJp: el => {
    ui.vibes.revealedJp.add(Number(el.dataset.idx));
    render();
  },
  revealVibesEn: el => {
    ui.vibes.revealedEn.add(Number(el.dataset.idx));
    render();
  },
  vibesToggleAll: () => {
    const scene = getCurrentScene();
    if (!scene || scene.mode !== 'vibes') return;
    const allOpen = scene.lines.every((_, idx) => ui.vibes.revealedJp.has(idx));
    if (allOpen) {
      ui.vibes.revealedJp.clear();
      ui.vibes.revealedEn.clear();
      ui.activeTokenKey = null;
    } else {
      scene.lines.forEach((_, idx) => ui.vibes.revealedJp.add(idx));
    }
    render();
  },
  finishVibes: () => {
    const scene = getCurrentScene();
    if (!scene) return;
    scene.lines.forEach((_, idx) => ui.vibes.revealedJp.add(idx));
    ui.vibes.finished = true;
    markSceneComplete(scene.id);
    render();
  },

  /* ---- Mode 2: Speak ---- */
  playSpeakPrompt: () => {
    const scene = getCurrentScene();
    if (!scene || scene.mode !== 'speak') return;
    const turn = scene.turns[ui.speak.turnIdx];
    if (!turn) return;
    const { rate, voiceURI } = getState().settings;
    clearPlaybackState();
    speakJa(toPlain(turn.promptJp), {
      audioKey: audioKeys.promptKey(scene.id, ui.speak.turnIdx),
      rate,
      voiceURI
    });
  },
  togglePromptEn: () => {
    ui.speak.showPromptEn = !ui.speak.showPromptEn;
    render();
  },
  pickReply: el => {
    const replyId = el.dataset.replyId;
    if (!replyId) return;
    ui.speak.chosenByTurn[ui.speak.turnIdx] = replyId;
    clearPlaybackState();
    render();
  },
  playSpeakReply: () => {
    const scene = getCurrentScene();
    if (!scene || scene.mode !== 'speak') return;
    const rep = getActiveSpeakReply(scene);
    if (!rep) return;
    const { rate, voiceURI } = getState().settings;
    clearPlaybackState();
    speakJa(toPlain(rep.jp), {
      audioKey: audioKeys.replyKey(scene.id, ui.speak.turnIdx, rep.id),
      rate,
      voiceURI
    });
  },
  shadowSpeakReply: () => {
    const scene = getCurrentScene();
    if (!scene || scene.mode !== 'speak') return;
    const rep = getActiveSpeakReply(scene);
    if (!rep) return;
    startShadow(
      `sr:${ui.speak.turnIdx}:${rep.id}`,
      toPlain(rep.jp),
      audioKeys.replyKey(scene.id, ui.speak.turnIdx, rep.id)
    );
  },
  speakPrev: () => {
    if (ui.speak.turnIdx <= 0) return;
    clearPlaybackState();
    ui.speak.turnIdx--;
    ui.speak.showPromptEn = false;
    ui.activeTokenKey = null;
    render();
  },
  speakNext: () => {
    const scene = getCurrentScene();
    if (!scene || scene.mode !== 'speak') return;
    clearPlaybackState();
    ui.activeTokenKey = null;
    if (ui.speak.turnIdx < scene.turns.length - 1) {
      ui.speak.turnIdx++;
      ui.speak.showPromptEn = false;
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      ui.speak.finished = true;
      markSceneComplete(scene.id);
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  },
  restartSpeak: () => {
    const scene = getCurrentScene();
    if (!scene) return;
    initSceneState(scene);
    render();
  },

  /* ---- Local Mic Check (Phase 2) ---- */
  toggleMicSpeak: () => {
    const scene = getCurrentScene();
    if (!scene || scene.mode !== 'speak') return;
    const rep = getActiveSpeakReply(scene);
    if (!rep) return;
    toggleMicForKey(`sr:${ui.speak.turnIdx}:${rep.id}`);
  },
  toggleMicVibes: el => {
    const scene = getCurrentScene();
    if (!scene || scene.mode !== 'vibes') return;
    const idx = Number(el.dataset.idx);
    if (!scene.lines[idx]) return;
    toggleMicForKey(`v:${idx}`);
  },
  playMic: async el => {
    const key = el.dataset.micKey;
    if (!key || !hasRecording(key)) return;
    if (ui.micPlayingKey === key && !ui.isComparingMic) {
      clearPlaybackState();
      render();
      return;
    }
    clearPlaybackState();
    ui.micPlayingKey = key;
    render();
    await playRecording(key);
    if (ui.micPlayingKey === key) {
      ui.micPlayingKey = null;
      render();
    }
  },
  compareMicSpeak: () => {
    const scene = getCurrentScene();
    if (!scene || scene.mode !== 'speak') return;
    const rep = getActiveSpeakReply(scene);
    if (!rep) return;
    const micKey = `sr:${ui.speak.turnIdx}:${rep.id}`;
    runCompareNativeThenMe(
      toPlain(rep.jp),
      audioKeys.replyKey(scene.id, ui.speak.turnIdx, rep.id),
      micKey
    );
  },
  compareMicVibes: el => {
    const scene = getCurrentScene();
    if (!scene || scene.mode !== 'vibes') return;
    const idx = Number(el.dataset.idx);
    const line = scene.lines[idx];
    if (!line) return;
    runCompareNativeThenMe(toPlain(line.jp), audioKeys.lineKey(scene.id, idx), `v:${idx}`, {
      vibesIdx: idx
    });
  },

  /* ---- On-Demand AI Scene Generator (Phase 3) ---- */
  generateScene: async () => {
    if (ui.genLoading) return;
    const level = ui.genLevel || getState().settings.level || 'N4';
    ui.genLoading = true;
    ui.genError = '';
    render();
    try {
      const scene = await generateCustomScene({
        topic: ui.genTopic,
        mode: ui.genMode,
        category: ui.genCategory,
        level,
        patterns: PATTERNS
      });
      addCustomScene(scene);
      requestPersistentStorageOnce();
      ui.genLoading = false;
      ui.genTopic = '';
      ui.genOpen = false;
      showToast('Scene created! Saved on this device.');
      router.openScene(scene.id);
    } catch (err) {
      ui.genLoading = false;
      ui.genError = err?.message || 'Could not generate scene.';
      render();
    }
  },
  deleteCustomScene: el => {
    const id = el.dataset.id;
    if (!id) return;
    deleteCustomScene(id);
    if (ui.todayOverrideId === id) ui.todayOverrideId = null;
    showToast('Custom scene deleted');
    render();
  }
};

/* ---------- Global Event Listeners ---------- */

document.addEventListener('click', event => {
  const target = event.target.closest('[data-act]');
  if (target) {
    const handler = ACTIONS[target.dataset.act];
    if (handler) handler(target, event);
    return;
  }
  const card = event.target.closest('[data-reply-card]');
  if (card && !event.target.closest('button')) {
    const radio = card.querySelector('[role="radio"][data-act="pickReply"]');
    if (radio) ACTIONS.pickReply(radio, event);
  }
});

document.addEventListener('input', event => {
  const target = event.target.closest('[data-input]');
  if (!target) return;
  const kind = target.dataset.input;
  if (kind === 'genTopic') {
    ui.genTopic = target.value;
    ui.genError = '';
  } else if (kind === 'geminiKey') {
    setGeminiKey(target.value);
    ui.genError = '';
  } else if (kind === 'geminiModel') {
    setGeminiModel(target.value);
  }
});

document.addEventListener('change', event => {
  const target = event.target.closest('[data-change]');
  if (!target) return;
  const kind = target.dataset.change;
  if (kind === 'setVoice') {
    updateSettings({ voiceURI: target.value });
  } else if (kind === 'importBackup') {
    handleImportFile(target);
  } else if (kind === 'genMode') {
    ui.genMode = target.value;
  } else if (kind === 'genCategory') {
    ui.genCategory = target.value;
  } else if (kind === 'genLevel') {
    ui.genLevel = target.value;
  }
});

document.addEventListener('keydown', event => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
  if (event.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)) return;

  const key = event.key;
  const lower = key.toLowerCase();

  if (key === 'Escape') {
    if (ui.activeTokenKey) {
      ui.activeTokenKey = null;
      render();
    } else if (
      ui.isPlayingFull ||
      ui.isPlayingRadio ||
      ui.playingLineIdx !== -1 ||
      ui.shadow ||
      ui.isShufflingVault ||
      ui.micRecordingKey ||
      ui.micPlayingKey ||
      ui.isComparingMic
    ) {
      compareSeqToken++;
      clearPlaybackState();
      render();
      if (ui.updateWaiting) maybeShowUpdateToast();
    }
    return;
  }

  if (ui.view !== 'scene') return;
  const scene = getCurrentScene();
  if (!scene) return;

  if (lower === 'f') {
    updateSettings({ furi: !getState().settings.furi });
    render();
  } else if (key === ' ' || event.code === 'Space') {
    event.preventDefault();
    if (scene.mode === 'vibes') {
      if (ui.isPlayingFull) ACTIONS.stopAudio();
      else ACTIONS.playFullVibes();
    } else if (scene.mode === 'speak' && !ui.speak.finished) {
      ACTIONS.playSpeakReply();
    }
  } else if (lower === 's') {
    if (scene.mode === 'speak' && !ui.speak.finished) {
      ACTIONS.shadowSpeakReply();
    } else if (scene.mode === 'vibes') {
      const idx =
        ui.playingLineIdx >= 0
          ? ui.playingLineIdx
          : ui.vibes.revealedJp.size
          ? [...ui.vibes.revealedJp][0]
          : 0;
      const line = scene.lines[idx];
      if (line) {
        ui.vibes.revealedJp.add(idx);
        startShadow(`v:${idx}`, toPlain(line.jp), audioKeys.lineKey(scene.id, idx));
      }
    }
  } else if (lower === 'l' && scene.mode === 'vibes') {
    ACTIONS.toggleVibesLoop();
  } else if (key === 'ArrowLeft' && scene.mode === 'speak' && !ui.speak.finished) {
    ACTIONS.speakPrev();
  } else if (key === 'ArrowRight' && scene.mode === 'speak' && !ui.speak.finished) {
    ACTIONS.speakNext();
  }
});

// Phase 2: Horizontal touch swipe between Speak turns on mobile
let touchStartX = 0;
let touchStartY = 0;
let touchTracking = false;

if (mainEl && typeof mainEl.addEventListener === 'function') {
  mainEl.addEventListener(
    'touchstart',
    event => {
      if (ui.view !== 'scene' || event.touches.length !== 1) return;
      const scene = getCurrentScene();
      if (!scene || scene.mode !== 'speak' || ui.speak.finished) return;
      if (event.target && event.target.closest('button, input, select, textarea, a, label')) return;
      touchStartX = event.touches[0].clientX;
      touchStartY = event.touches[0].clientY;
      touchTracking = true;
    },
    { passive: true }
  );

  mainEl.addEventListener(
    'touchend',
    event => {
      if (!touchTracking || !event.changedTouches.length) return;
      touchTracking = false;
      const dx = event.changedTouches[0].clientX - touchStartX;
      const dy = event.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) >= 72 && Math.abs(dy) < 48) {
        if (dx < 0) ACTIONS.speakNext();
        else ACTIONS.speakPrev();
      }
    },
    { passive: true }
  );
}

window.addEventListener('hashchange', router.syncFromHash);

// Phase A4: cross-tab & installed-app <-> browser tab sync
window.addEventListener('storage', event => {
  if (event.key !== STORAGE_KEY) return;
  reloadState();
  applyTheme();
  render();
});

// Phase B4: quiet Android install prompt
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  deferredInstallPrompt = event;
  ui.canInstall = true;
  if (ui.view === 'home' && ui.prefsOpen) render();
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  ui.canInstall = false;
  ui.isStandalone = true;
  if (ui.view === 'home' && ui.prefsOpen) render();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if ((ui.shadow && ui.shadow.phase !== 'done') || ui.micRecordingKey || ui.micPlayingKey || ui.isComparingMic) {
      compareSeqToken++;
      clearPlaybackState();
      render();
    }
  } else {
    render();
  }
});

if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  if (typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', () => {
      if ((getState().settings.theme || 'auto') === 'auto') applyTheme();
    });
  }
}

/* ---------- Boot ---------- */

detectPlatform();
applyTheme();
router.syncFromHash();
registerServiceWorker();
refreshStorageInfo();

loadAudioManifest().then(async () => {
  const count = getAllAudioUrls().length;
  if (count) {
    ui.offlineSizeMb = Math.max(0.5, (count * 20.5) / 1024).toFixed(1);
    if (await isAllAudioCached()) {
      ui.offlineStatus = 'saved';
    }
  }
  if (ui.view === 'home' && ui.prefsOpen) render();
});

onVoicesReady(() => {
  if (ui.view === 'home' && ui.prefsOpen) render();
});
