// Transient UI state, playback reset helpers, and toast notifications.

import { getState } from './state.js';
import { stopAudio } from './audio.js';

export const ui = {
  view: 'home', // 'home' | 'scenes' | 'scene' | 'vault'
  prevListView: 'home',
  sceneId: null,
  todayOverrideId: null,
  categoryFilter: 'all',
  modeFilter: 'all',
  prefsOpen: false,
  activeTokenKey: null,
  isPlayingFull: false,
  playingLineIdx: -1,
  isShufflingVault: false,
  playingVaultIdx: -1,
  shadow: null, // { targetKey, phase: 'listen' | 'speak' | 'done', progress, remaining }
  vibes: {
    revealedJp: new Set(),
    revealedEn: new Set(),
    finished: false
  },
  speak: {
    turnIdx: 0,
    chosenByTurn: {},
    showPromptEn: false,
    finished: false
  }
};

let toastTimer = null;

export function showToast(msg) {
  const toastEl = document.getElementById('toast');
  if (!toastEl) return;
  toastEl.textContent = msg;
  toastEl.classList.add('is-shown');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('is-shown'), 2200);
}

export function clearPlaybackState() {
  stopAudio();
  ui.isPlayingFull = false;
  ui.playingLineIdx = -1;
  ui.isShufflingVault = false;
  ui.playingVaultIdx = -1;
  ui.shadow = null;
}

export function initSceneState(scene) {
  clearPlaybackState();
  ui.activeTokenKey = null;
  const state = getState();

  if (scene.mode === 'vibes') {
    const revealedJp = new Set();
    if (!state.settings.vibesAudioFirst) {
      scene.lines.forEach((_, idx) => revealedJp.add(idx));
    }
    ui.vibes = {
      revealedJp,
      revealedEn: new Set(),
      finished: false
    };
  } else if (scene.mode === 'speak') {
    const chosenByTurn = {};
    scene.turns.forEach((t, idx) => {
      chosenByTurn[idx] = t.replies[0]?.id || '';
    });
    ui.speak = {
      turnIdx: 0,
      chosenByTurn,
      showPromptEn: false,
      finished: false
    };
  }
}
