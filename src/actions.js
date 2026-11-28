// Delegated UI action handlers (Navigation, Prefs, Vault, Vibes/Radio, Speak, Mic Check).

import { SCENES, getSceneById, isVocabLoaded, loadVocab } from '../data/index.js';
import {
  getState,
  updateSettings,
  markSceneComplete,
  toggleVaultItem,
  removeVaultItem,
  pickTodaysScene
} from './state.js';
import {
  audioKeys,
  getOfflineAudioUrls,
  prefetchAudioUrls,
  speakJa,
  playSequence,
  pauseSequence,
  resumeSequence,
  runShadowOnce
} from './audio.js';
import { startRecording, stopRecording, playRecording, hasRecording } from './mic.js';
import { toPlain } from './jp.js';
import { ui, clearPlaybackState, initSceneState, showToast } from './ui.js';
import { shadowLabel } from './views/components.js';
import { getVibesAudioItems } from './views/vibes.js';

export function createActions({ router, render, platform, backup }) {
  let compareSeqToken = 0;

  function getCurrentScene() {
    return ui.sceneId ? getSceneById(ui.sceneId) : null;
  }

  function getActiveSpeakReply(scene) {
    const turn = scene.turns[ui.speak.turnIdx];
    if (!turn) return null;
    const chosenId = ui.speak.chosenByTurn[ui.speak.turnIdx];
    return turn.replies.find(r => r.id === chosenId) || turn.replies[0] || null;
  }

  function cancelCompare() {
    compareSeqToken++;
  }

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
    cancelCompare();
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

  function toggleMicForKey(micKey) {
    if (ui.micRecordingKey === micKey) {
      stopRecording();
      return;
    }
    cancelCompare();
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
      // Only clear UI if this compare still owns playback (never clobber a new line's highlight).
      if (myToken === compareSeqToken && ui.isComparingMic) {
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
    if (myToken === compareSeqToken && ui.isComparingMic) {
      ui.micPlayingKey = null;
      ui.isComparingMic = false;
      ui.playingLineIdx = -1;
      render();
    }
  }

  const actions = {
    /* ---- Navigation & Preferences ---- */
    nav: el => router.navigate(el.dataset.view || 'home'),
    openScene: el => router.openScene(el.dataset.id),
    openRadioScene: el => router.openScene(el.dataset.id, { preserveRadio: true }),
    backFromScene: () => router.navigate(ui.prevListView || 'home', { preserveRadio: true }),
    reloadPage: () => window.location.reload(),

    shuffleToday: () => {
      const shortScenes = SCENES.filter(s => (Number(s.minutes) || 2) <= 3);
      const base = shortScenes.length ? shortScenes : SCENES;
      const current = ui.todayOverrideId || pickTodaysScene(base)?.id;
      const pool = base.filter(s => s.id !== current);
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
      const darkNow = platform.isDarkEffective(getState().settings.theme || 'auto');
      updateSettings({ theme: darkNow ? 'light' : 'dark' });
      platform.applyTheme();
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
    exportBackup: () => backup.exportBackupDownload(render),
    shareBackup: () => backup.shareBackupFile(render),
    triggerImportBackup: () => {
      document.getElementById('import-backup-file')?.click();
    },
    installApp: () => platform.promptInstallApp(render),
    saveOfflineAudio: async () => {
      if (ui.offlineStatus === 'downloading') return;
      const urls = getOfflineAudioUrls(SCENES, getState().vault);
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
      await platform.refreshStorageInfo(render);
      showToast(failed === 0 ? 'All audio saved for offline ✓' : 'Some clips couldn’t be cached — try again when online.');
      render();
    },

    /* ---- Shared Audio & Breakdowns ---- */
    speakText: el => {
      const { rate, voiceURI } = getState().settings;
      cancelCompare();
      clearPlaybackState();
      speakJa(el.dataset.text || '', { rate, voiceURI });
    },
    stopAudio: () => {
      cancelCompare();
      clearPlaybackState();
      render();
      if (ui.updateWaiting) platform.maybeShowUpdatePrompt();
    },
    inspectToken: (el, event) => {
      event.stopPropagation();
      const key = el.dataset.tokKey;
      ui.activeTokenKey = ui.activeTokenKey === key ? null : key;
      if (ui.activeTokenKey && !isVocabLoaded()) {
        loadVocab().then(ok => {
          if (ok && ui.activeTokenKey) render();
        });
      }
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
      if (res.saved) platform.requestPersistentStorageOnce(render);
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
      cancelCompare();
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
              if (ui.updateWaiting) platform.maybeShowUpdatePrompt();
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
            if (ui.updateWaiting) platform.maybeShowUpdatePrompt();
          }
        }
      );
    },

    /* ---- Mode 1: Vibes & Background Radio ---- */
    toggleVibesLoop: () => {
      ui.vibesLoop = !ui.vibesLoop;
      render();
    },
    toggleRadioPause: () => {
      if (!ui.isPlayingRadio) return;
      if (ui.radioPaused) resumeSequence();
      else pauseSequence();
    },
    playRadio: () => {
      const cat = ui.categoryFilter || 'all';
      const patId = ui.patternFilter || null;
      const radioScenes = SCENES.filter(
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
      cancelCompare();
      clearPlaybackState();
      ui.isPlayingRadio = true;
      ui.radioPaused = false;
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
        pauseable: true,
        jumpByGroup: true,
        onPauseChange: paused => {
          ui.radioPaused = paused;
          render();
        },
        media: {
          title: queue[0].sceneTitle,
          artist: `${radioScenes[0].vibeTag} · Radio`,
          onStop: () => {
            clearPlaybackState();
            render();
            if (ui.updateWaiting) platform.maybeShowUpdatePrompt();
          }
        },
        onIndex: qIdx => {
          const cur = queue[qIdx];
          if (!cur) return;
          ui.radioSceneId = cur.sceneId;
          ui.radioSceneTitle = cur.sceneTitle;
          ui.radioLineNum = cur.lineNum;
          ui.radioLineTotal = cur.lineTotal;
          if (ui.view === 'scenes' || ui.view === 'scene') render();
        },
        onDone: ({ error } = {}) => {
          ui.isPlayingRadio = false;
          ui.radioPaused = false;
          ui.radioSceneId = null;
          ui.radioSceneTitle = '';
          if (error) showToast('Audio playback unavailable');
          render();
          if (ui.updateWaiting) platform.maybeShowUpdatePrompt();
        }
      });
    },
    playFullVibes: () => {
      const scene = getCurrentScene();
      if (!scene || scene.mode !== 'vibes') return;
      const { rate, voiceURI } = getState().settings;
      cancelCompare();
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
            if (ui.updateWaiting) platform.maybeShowUpdatePrompt();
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
          if (ui.updateWaiting) platform.maybeShowUpdatePrompt();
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
      cancelCompare();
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
      cancelCompare();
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
      cancelCompare();
      clearPlaybackState();
      render();
    },
    playSpeakReply: () => {
      const scene = getCurrentScene();
      if (!scene || scene.mode !== 'speak') return;
      const rep = getActiveSpeakReply(scene);
      if (!rep) return;
      const { rate, voiceURI } = getState().settings;
      cancelCompare();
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
      cancelCompare();
      clearPlaybackState();
      ui.speak.turnIdx--;
      ui.speak.showPromptEn = false;
      ui.activeTokenKey = null;
      render();
    },
    speakNext: () => {
      const scene = getCurrentScene();
      if (!scene || scene.mode !== 'speak') return;
      cancelCompare();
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
      cancelCompare();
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
      cancelCompare();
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
      runCompareNativeThenMe(
        toPlain(rep.jp),
        audioKeys.replyKey(scene.id, ui.speak.turnIdx, rep.id),
        `sr:${ui.speak.turnIdx}:${rep.id}`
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
    }
  };

  return { actions, startShadow, cancelCompare, getCurrentScene };
}
