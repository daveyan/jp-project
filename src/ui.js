// Transient UI state, playback reset helpers, and toast notifications.

import { getState } from './state.js';
import { stopAudio } from './audio.js';
import { stopRecording, stopMicPlayback, clearAllRecordings } from './mic.js';
import { esc } from './jp.js';

export const ui = {
  view: 'home', // 'home' | 'scenes' | 'scene' | 'vault'
  prevListView: 'home',
  sceneId: null,
  todayOverrideId: null,
  categoryFilter: 'all',
  modeFilter: 'all',
  patternFilter: null,
  prefsOpen: false,
  genOpen: false,
  genLoading: false,
  genError: '',
  genTopic: '',
  genMode: 'vibes',
  genCategory: 'watches',
  genLevel: '',
  activeTokenKey: null,
  isPlayingFull: false,
  playingLineIdx: -1,
  vibesLoop: false,
  isPlayingRadio: false,
  radioSceneId: null,
  radioSceneTitle: '',
  radioLineNum: 0,
  radioLineTotal: 0,
  isShufflingVault: false,
  playingVaultIdx: -1,
  shadow: null, // { targetKey, phase: 'listen' | 'speak' | 'done', progress, remaining }
  micRecordingKey: null,
  micPlayingKey: null,
  isComparingMic: false,
  storagePersisted: false,
  storageEstimateMb: null,
  canInstall: false,
  isStandalone: false,
  isIosSafari: false,
  offlineStatus: 'idle', // 'idle' | 'downloading' | 'saved'
  offlineProgress: 0,    // 0..1 while downloading
  offlineSizeMb: null,
  updateWaiting: false,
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
let toastActionHandler = null;

export function showToast(msg, { actionLabel = '', onAction = null, persistent = false } = {}) {
  const toastEl = document.getElementById('toast');
  if (!toastEl) return;
  toastActionHandler = onAction;

  if (actionLabel && onAction) {
    toastEl.innerHTML = `<span>${esc(msg)}</span><button type="button" class="toast-action" data-toast-action>${esc(actionLabel)}</button>`;
    const btn = toastEl.querySelector('[data-toast-action]');
    if (btn) {
      btn.addEventListener('click', () => {
        const fn = toastActionHandler;
        hideToast();
        if (fn) fn();
      });
    }
  } else {
    toastEl.textContent = msg;
  }

  toastEl.classList.add('is-shown');
  toastEl.classList.toggle('has-action', Boolean(actionLabel && onAction));
  clearTimeout(toastTimer);
  if (!persistent) {
    toastTimer = setTimeout(hideToast, 2400);
  }
}

export function hideToast() {
  const toastEl = document.getElementById('toast');
  clearTimeout(toastTimer);
  toastActionHandler = null;
  if (!toastEl) return;
  toastEl.classList.remove('is-shown', 'has-action');
}

export function clearPlaybackState() {
  stopAudio();
  stopRecording();
  stopMicPlayback();
  ui.isPlayingFull = false;
  ui.playingLineIdx = -1;
  ui.isPlayingRadio = false;
  ui.radioSceneId = null;
  ui.radioSceneTitle = '';
  ui.radioLineNum = 0;
  ui.radioLineTotal = 0;
  ui.isShufflingVault = false;
  ui.playingVaultIdx = -1;
  ui.shadow = null;
  ui.micRecordingKey = null;
  ui.micPlayingKey = null;
  ui.isComparingMic = false;
}

export function initSceneState(scene) {
  clearAllRecordings();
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
