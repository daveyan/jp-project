import { SCENES, LOAD_ERROR, getSceneById } from '../data/index.js';
import { getState, updateSettings, markSceneComplete, toggleVaultItem, removeVaultItem, pickTodaysScene } from './state.js';
import {
  audioKeys,
  loadAudioManifest,
  onVoicesReady,
  speakJa,
  playSequence,
  runShadowOnce
} from './audio.js';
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

const FOCUS_ATTR_MAP = {
  idx: 'data-idx',
  id: 'data-id',
  val: 'data-val',
  tokKey: 'data-tok-key',
  replyId: 'data-reply-id',
  view: 'data-view',
  surface: 'data-surface',
  text: 'data-text'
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
      });
    }
  } else if (ui.view === 'scenes') {
    mainEl.innerHTML = renderScenes(SCENES, ui);
  } else if (ui.view === 'vault') {
    mainEl.innerHTML = renderVault(ui);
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

const router = createRouter(render);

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
  return ui.sceneId ? getSceneById(ui.sceneId) : null;
}

function getActiveSpeakReply(scene) {
  const turn = scene.turns[ui.speak.turnIdx];
  if (!turn) return null;
  const chosenId = ui.speak.chosenByTurn[ui.speak.turnIdx];
  return turn.replies.find(r => r.id === chosenId) || turn.replies[0] || null;
}

const ACTIONS = {
  /* ---- Navigation & Preferences ---- */
  nav: el => router.navigate(el.dataset.view || 'home'),
  openScene: el => router.openScene(el.dataset.id),
  backFromScene: () => router.navigate(ui.prevListView || 'home'),
  reloadPage: () => window.location.reload(),

  shuffleToday: () => {
    const current = ui.todayOverrideId || pickTodaysScene(SCENES)?.id;
    const pool = SCENES.filter(s => s.id !== current);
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

  /* ---- Shared Audio & Breakdowns ---- */
  speakText: el => {
    const { rate, voiceURI } = getState().settings;
    clearPlaybackState();
    speakJa(el.dataset.text || '', { rate, voiceURI });
  },
  stopAudio: () => {
    clearPlaybackState();
    render();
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
        }
      }
    );
  },

  /* ---- Mode 1: Vibes ---- */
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
      media: {
        title: scene.title,
        artist: `${scene.vibeTag} · PeraPera`,
        onStop: () => {
          clearPlaybackState();
          render();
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
  }
};

document.addEventListener('click', event => {
  const target = event.target.closest('[data-act]');
  if (target) {
    const handler = ACTIONS[target.dataset.act];
    if (handler) handler(target, event);
    return;
  }
  // Clicking anywhere on a reply card delegates cleanly to its accessible radio button.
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
  }
});

document.addEventListener('keydown', event => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
  if (event.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)) return;

  if (event.key === 'Escape') {
    if (ui.activeTokenKey) {
      ui.activeTokenKey = null;
      render();
    } else if (ui.isPlayingFull || ui.playingLineIdx !== -1 || ui.shadow || ui.isShufflingVault) {
      clearPlaybackState();
      render();
    }
  } else if (event.key.toLowerCase() === 'f' && ui.view === 'scene') {
    updateSettings({ furi: !getState().settings.furi });
    render();
  }
});

window.addEventListener('hashchange', router.syncFromHash);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (ui.shadow && ui.shadow.phase !== 'done') {
      clearPlaybackState();
      render();
    }
  } else {
    render();
  }
});

loadAudioManifest().then(() => {
  if (ui.view === 'home' && ui.prefsOpen) render();
});

onVoicesReady(() => {
  if (ui.view === 'home' && ui.prefsOpen) render();
});

if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  if (typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', () => {
      if ((getState().settings.theme || 'auto') === 'auto') applyTheme();
    });
  }
}

applyTheme();
router.syncFromHash();
