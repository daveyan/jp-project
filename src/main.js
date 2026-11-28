import { SCENES, LOAD_ERROR, getSceneById, isVocabLoaded, loadVocab } from '../data/index.js';
import { STORAGE_KEY, getState, reloadState, updateSettings, pickTodaysScene } from './state.js';
import {
  audioKeys,
  loadAudioManifest,
  getOfflineAudioUrls,
  getAudioUrlsBytes,
  isAllAudioCached,
  onVoicesReady
} from './audio.js';
import { esc, toPlain } from './jp.js';
import { ui, clearPlaybackState } from './ui.js';
import { createRouter } from './router.js';
import * as platform from './platform.js';
import * as backup from './backup.js';
import { createActions } from './actions.js';
import { renderHome } from './views/home.js';
import { renderScenes } from './views/scenes.js';
import { renderVibes } from './views/vibes.js';
import { renderSpeak } from './views/speak.js';
import { renderVault } from './views/vault.js';

// One-time cleanup for the removed in-app generator keys (review #4 §1.1).
try {
  ['perapera.geminiKey', 'perapera.geminiModel'].forEach(k => localStorage.removeItem(k));
} catch {
  // Ignore storage restrictions
}

const mainEl = document.getElementById('main');
const navEl = document.getElementById('nav');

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

function pickNextScene(currentId) {
  const others = SCENES.filter(s => s.id !== currentId);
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

  if (ui.view === 'home') {
    mainEl.innerHTML = renderHome(SCENES, ui);
    const prefsEl = mainEl.querySelector('#prefs-card');
    if (prefsEl) {
      prefsEl.addEventListener('toggle', () => {
        ui.prefsOpen = prefsEl.open;
        if (prefsEl.open) platform.refreshStorageInfo(render);
      });
    }
  } else if (ui.view === 'scenes') {
    mainEl.innerHTML = renderScenes(SCENES, ui);
  } else if (ui.view === 'vault') {
    mainEl.innerHTML = renderVault(ui);
    if (!isVocabLoaded()) {
      loadVocab().then(ok => {
        if (ok && ui.view === 'vault') render();
      });
    }
  } else if (ui.view === 'scene') {
    const scene = getSceneById(ui.sceneId);
    if (!scene) {
      mainEl.innerHTML = renderHome(SCENES, ui);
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

const router = createRouter(render, {
  onOpenScene: scene => platform.prefetchSceneAudio(scene, render)
});
const { actions: ACTIONS, startShadow, cancelCompare, getCurrentScene } = createActions({
  router,
  render,
  platform,
  backup
});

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

document.addEventListener('change', event => {
  const target = event.target.closest('[data-change]');
  if (!target) return;
  if (target.dataset.change === 'setVoice') {
    updateSettings({ voiceURI: target.value });
  } else if (target.dataset.change === 'importBackup') {
    backup.handleImportFile(target, {
      onRender: render,
      onImported: () => platform.requestPersistentStorageOnce(render)
    });
  }
});

const INTERACTIVE_SEL = 'button, a, input, select, textarea, summary, label, [role="radio"], [contenteditable]';

document.addEventListener('keydown', event => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
  const tag = event.target?.tagName || '';
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;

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
      cancelCompare();
      clearPlaybackState();
      render();
      if (ui.updateWaiting) platform.maybeShowUpdatePrompt();
    }
    return;
  }

  if (ui.view !== 'scene') return;
  const scene = getCurrentScene();
  if (!scene) return;

  // Never hijack Space/Arrows/S/L when focus is on a button, radio, or other interactive control.
  if (event.target?.closest?.(INTERACTIVE_SEL)) return;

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
  } else if (
    key === 'ArrowRight' &&
    scene.mode === 'speak' &&
    !ui.speak.finished &&
    ui.speak.turnIdx < scene.turns.length - 1
  ) {
    // Only move between turns; finishing requires the explicit Finish button.
    ACTIONS.speakNext();
  }
});

// Phase 2: Horizontal touch swipe between Speak turns on mobile
// (ignores touches near screen edges so Android's edge-swipe back gesture works normally,
// and never finishes the conversation on the last turn).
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
      if (event.target?.closest?.(INTERACTIVE_SEL)) return;
      const x = event.touches[0].clientX;
      const vw = window.innerWidth || 0;
      if (x <= 24 || (vw > 0 && x >= vw - 24)) return;
      touchStartX = x;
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
      const scene = getCurrentScene();
      if (!scene || scene.mode !== 'speak' || ui.speak.finished) return;
      const dx = event.changedTouches[0].clientX - touchStartX;
      const dy = event.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) >= 72 && Math.abs(dy) < 48) {
        if (dx < 0) {
          if (ui.speak.turnIdx < scene.turns.length - 1) ACTIONS.speakNext();
        } else {
          ACTIONS.speakPrev();
        }
      }
    },
    { passive: true }
  );
}

window.addEventListener('hashchange', router.syncFromHash);

window.addEventListener('storage', event => {
  if (event.key !== STORAGE_KEY) return;
  reloadState();
  platform.applyTheme();
  render();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if ((ui.shadow && ui.shadow.phase !== 'done') || ui.micRecordingKey || ui.micPlayingKey || ui.isComparingMic) {
      cancelCompare();
      clearPlaybackState({ preserveRadio: true });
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
      if ((getState().settings.theme || 'auto') === 'auto') platform.applyTheme();
    });
  }
}

/* ---------- Boot ---------- */

platform.detectPlatform();
platform.applyTheme();
platform.initInstallHandlers(render);
router.syncFromHash();
platform.registerServiceWorker();
platform.refreshStorageInfo(render);

loadAudioManifest().then(async () => {
  const urls = getOfflineAudioUrls(SCENES, getState().vault);
  if (urls.length) {
    const bytes = getAudioUrlsBytes(urls);
    ui.offlineSizeMb = bytes > 0 ? Math.max(0.1, bytes / (1024 * 1024)).toFixed(1) : null;
    if (await isAllAudioCached(urls)) {
      ui.offlineStatus = 'saved';
    }
  }
  if (ui.view === 'home' && ui.prefsOpen) render();
});

onVoicesReady(() => {
  if (ui.view === 'home' && ui.prefsOpen) render();
});
