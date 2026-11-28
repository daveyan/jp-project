// Hybrid audio engine:
// 1. Reuses a single HTMLAudioElement for Neural TTS MP3s (iOS Safari autoplay-safe across lines).
// 2. Gracefully falls back to browser speechSynthesis when uncached.
// 3. Guarantees every async wait settles on stopAudio() so UI never freezes.
// 4. Exposes MediaSession controls (artwork, pause/stop, previous/next track) for pocket listening.
// 5. Prefetches scene & full-library audio into Cache Storage ('perapera-audio') for offline use.

import { toPlain } from './jp.js';

const HAS_SPEECH =
  typeof window !== 'undefined' &&
  'speechSynthesis' in window &&
  typeof window.SpeechSynthesisUtterance !== 'undefined';

export const AUDIO_CACHE_NAME = 'perapera-audio';

export const audioKeys = {
  lineKey: (sceneId, idx) => `${sceneId}:line:${idx}`,
  promptKey: (sceneId, turnIdx) => `${sceneId}:turn:${turnIdx}:prompt`,
  replyKey: (sceneId, turnIdx, replyId) => `${sceneId}:turn:${turnIdx}:${replyId}`,
  textKey: plain => `text:${plain}`
};

let activeToken = 0;
let rafId = null;
let speechTimer = null;
let pauseTimer = null;
let sharedAudio = null;

// Active cancellation callbacks so stopAudio() settles every pending promise cleanly.
const cancelWaiters = new Set();

let audioManifest = {};
let audioSizes = {};
let manifestLoaded = false;
let seqPauseState = null;

function registerWaiter(fn) {
  cancelWaiters.add(fn);
  return () => cancelWaiters.delete(fn);
}

function getSharedAudio() {
  if (!sharedAudio && typeof Audio !== 'undefined') {
    sharedAudio = new Audio();
    sharedAudio.preload = 'auto';
  }
  return sharedAudio;
}

export async function loadAudioManifest() {
  if (manifestLoaded || typeof fetch === 'undefined') return audioManifest;
  manifestLoaded = true;
  try {
    const [mRes, sRes] = await Promise.all([
      fetch('./audio/manifest.json', { cache: 'no-cache' }),
      fetch('./audio/sizes.json', { cache: 'no-cache' }).catch(() => null)
    ]);
    if (mRes && mRes.ok) {
      const data = await mRes.json();
      if (data && typeof data === 'object') {
        audioManifest = data;
      }
    }
    if (sRes && sRes.ok) {
      const sizes = await sRes.json();
      if (sizes && typeof sizes === 'object') {
        audioSizes = sizes;
      }
    }
  } catch {
    // Manifest is optional; browser speechSynthesis acts as fallback.
  }
  return audioManifest;
}

export function getAudioManifest() {
  return audioManifest;
}

export function hasNeuralAudio() {
  return Object.keys(audioManifest).length > 0;
}

export function isSpeechSupported() {
  return HAS_SPEECH || hasNeuralAudio();
}

export function getJaVoices() {
  if (!HAS_SPEECH) return [];
  try {
    return window.speechSynthesis
      .getVoices()
      .filter(v => /^ja\b|^ja[-_]/i.test(v.lang))
      .sort((a, b) => {
        const score = v =>
          (/enhanced|premium|natural|kyoko|otoya|nanami|keita|google/i.test(v.name) ? 2 : 0) +
          (v.localService ? 1 : 0);
        return score(b) - score(a);
      });
  } catch {
    return [];
  }
}

export function onVoicesReady(cb) {
  if (!HAS_SPEECH) return;
  const voices = getJaVoices();
  if (voices.length) cb(voices);
  try {
    window.speechSynthesis.addEventListener('voiceschanged', () => cb(getJaVoices()));
  } catch {
    window.speechSynthesis.onvoiceschanged = () => cb(getJaVoices());
  }
}

function mediaArtwork() {
  if (typeof window === 'undefined' || !window.location?.href) return [];
  try {
    return [
      { src: new URL('./icons/icon-192.png', window.location.href).href, sizes: '192x192', type: 'image/png' },
      { src: new URL('./icons/icon-512.png', window.location.href).href, sizes: '512x512', type: 'image/png' }
    ];
  } catch {
    return [];
  }
}

export function setMediaSession({
  title = 'PeraPera',
  artist = 'Japanese Listening',
  playbackState = 'playing',
  onPlay = null,
  onPause = null,
  onStop = null,
  onPrev = null,
  onNext = null
} = {}) {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  try {
    if (typeof window !== 'undefined' && 'MediaMetadata' in window) {
      navigator.mediaSession.metadata = new window.MediaMetadata({
        title,
        artist,
        album: 'PeraPera',
        artwork: mediaArtwork()
      });
    }
    navigator.mediaSession.playbackState = playbackState;
    const handleStop = () => {
      if (onStop) onStop();
      else stopAudio();
    };
    navigator.mediaSession.setActionHandler('play', onPlay || null);
    navigator.mediaSession.setActionHandler('pause', onPause || handleStop);
    navigator.mediaSession.setActionHandler('stop', handleStop);
    navigator.mediaSession.setActionHandler('previoustrack', onPrev || null);
    navigator.mediaSession.setActionHandler('nexttrack', onNext || null);
  } catch {
    // Ignore browsers with partial MediaSession support.
  }
}

export function clearMediaSession() {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.playbackState = 'none';
    navigator.mediaSession.setActionHandler('play', null);
    navigator.mediaSession.setActionHandler('pause', null);
    navigator.mediaSession.setActionHandler('stop', null);
    navigator.mediaSession.setActionHandler('previoustrack', null);
    navigator.mediaSession.setActionHandler('nexttrack', null);
  } catch {
    // Ignore
  }
}

function stopCurrentMp3() {
  if (!sharedAudio) return;
  try {
    sharedAudio.pause();
    sharedAudio.onended = null;
    sharedAudio.onerror = null;
  } catch {
    // Ignore media cleanup errors
  }
}

function flushWaiters() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  if (speechTimer !== null) {
    clearTimeout(speechTimer);
    speechTimer = null;
  }
  if (pauseTimer !== null) {
    clearTimeout(pauseTimer);
    pauseTimer = null;
  }
  stopCurrentMp3();
  if (HAS_SPEECH) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore cancel errors
    }
  }
  const waiters = [...cancelWaiters];
  cancelWaiters.clear();
  for (const settle of waiters) {
    try {
      settle();
    } catch {
      // Ignore
    }
  }
}

export function stopAudio() {
  activeToken++;
  seqPauseState = null;
  flushWaiters();
  clearMediaSession();
}

export function pauseSequence() {
  if (!seqPauseState || seqPauseState.token !== activeToken || seqPauseState.paused) return false;
  seqPauseState.paused = true;
  if (sharedAudio && !sharedAudio.paused && !sharedAudio.ended) {
    try {
      sharedAudio.pause();
    } catch {
      // Ignore
    }
  }
  if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
    try {
      navigator.mediaSession.playbackState = 'paused';
    } catch {
      // Ignore
    }
  }
  seqPauseState.onPauseChange?.(true);
  return true;
}

export function resumeSequence() {
  if (!seqPauseState || seqPauseState.token !== activeToken || !seqPauseState.paused) return false;
  seqPauseState.paused = false;
  if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
    try {
      navigator.mediaSession.playbackState = 'playing';
    } catch {
      // Ignore
    }
  }
  if (sharedAudio && sharedAudio.src && sharedAudio.paused && !sharedAudio.ended && sharedAudio.onended) {
    try {
      const p = sharedAudio.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // Ignore
    }
  }
  const waiters = [...seqPauseState.resumeWaiters];
  seqPauseState.resumeWaiters.clear();
  for (const fn of waiters) fn();
  seqPauseState.onPauseChange?.(false);
  return true;
}

function waitWhilePaused(token) {
  if (!seqPauseState || seqPauseState.token !== token || !seqPauseState.paused) {
    return Promise.resolve(token === activeToken);
  }
  return new Promise(resolve => {
    let settled = false;
    const stateRef = seqPauseState;
    const done = ok => {
      if (settled) return;
      settled = true;
      unregister();
      stateRef.resumeWaiters.delete(onResume);
      resolve(ok && token === activeToken);
    };
    const onResume = () => done(true);
    const unregister = registerWaiter(() => done(false));
    stateRef.resumeWaiters.add(onResume);
  });
}

function pickVoice(preferredURI) {
  const voices = getJaVoices();
  if (!voices.length) return null;
  if (preferredURI) {
    const match = voices.find(v => v.voiceURI === preferredURI);
    if (match) return match;
  }
  return voices[0];
}

function resolveMp3Url(text, audioKey) {
  if (audioKey && audioManifest[audioKey]) return audioManifest[audioKey];
  if (text && audioManifest[audioKeys.textKey(text)]) return audioManifest[audioKeys.textKey(text)];
  return null;
}

function waitMs(ms, token) {
  return new Promise(resolve => {
    if (token !== activeToken) {
      resolve(false);
      return;
    }
    let settled = false;
    const done = completed => {
      if (settled) return;
      settled = true;
      unregister();
      if (pauseTimer !== null) {
        clearTimeout(pauseTimer);
        pauseTimer = null;
      }
      resolve(completed && token === activeToken);
    };
    const unregister = registerWaiter(() => done(false));
    pauseTimer = setTimeout(() => done(true), ms);
  });
}

function playMp3(url, { rate = 1.0, token }) {
  return new Promise(resolve => {
    const audio = getSharedAudio();
    if (!audio || token !== activeToken) {
      resolve({ ok: false, durationMs: 0, cancelled: true, error: false });
      return;
    }

    stopCurrentMp3();
    const clampedRate = Math.max(0.6, Math.min(1.5, Number(rate) || 1.0));
    audio.defaultPlaybackRate = clampedRate;
    audio.src = url;
    audio.playbackRate = clampedRate;

    const startedAt = performance.now();
    let settled = false;

    const finish = ({ ok, cancelled = false, error = false }) => {
      if (settled) return;
      settled = true;
      unregister();
      audio.onended = null;
      audio.onerror = null;
      const measuredMs =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? Math.round((audio.duration * 1000) / clampedRate)
          : Math.max(600, performance.now() - startedAt);
      resolve({
        ok,
        durationMs: measuredMs,
        cancelled: cancelled || token !== activeToken,
        error
      });
    };

    const unregister = registerWaiter(() => finish({ ok: false, cancelled: true, error: false }));

    audio.onended = () => finish({ ok: true, cancelled: false, error: false });
    audio.onerror = () => finish({ ok: false, cancelled: false, error: true });

    try {
      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => finish({ ok: false, cancelled: false, error: true }));
      }
    } catch {
      finish({ ok: false, cancelled: false, error: true });
    }
  });
}

/**
 * Speak a Japanese line using pre-generated neural MP3 if available, else speechSynthesis.
 * Always resolves with `{ durationMs, cancelled, error }`.
 */
export async function speakJa(text, { audioKey = '', rate = 1.0, voiceURI = '', token = null } = {}) {
  let myToken = token;
  if (myToken === null) {
    stopAudio();
    myToken = activeToken;
  }

  const mp3Url = resolveMp3Url(text, audioKey);
  if (mp3Url) {
    const mp3Res = await playMp3(mp3Url, { rate, token: myToken });
    if (mp3Res.ok || mp3Res.cancelled) {
      return { durationMs: mp3Res.durationMs, cancelled: mp3Res.cancelled, error: false };
    }
  }

  if (!HAS_SPEECH || !text) {
    return {
      durationMs: Math.max(1200, (text || '').length * 140),
      cancelled: false,
      error: true
    };
  }

  return new Promise(resolve => {
    let settled = false;

    const finish = ({ durationMs = 0, cancelled = false, error = false }) => {
      if (settled) return;
      settled = true;
      unregister();
      if (speechTimer !== null) {
        clearTimeout(speechTimer);
        speechTimer = null;
      }
      resolve({
        durationMs,
        cancelled: cancelled || myToken !== activeToken,
        error
      });
    };

    const unregister = registerWaiter(() => finish({ durationMs: 0, cancelled: true, error: false }));

    const startSpeech = () => {
      if (settled || myToken !== activeToken) {
        finish({ durationMs: 0, cancelled: true, error: false });
        return;
      }

      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'ja-JP';
      utter.rate = Math.max(0.6, Math.min(1.5, Number(rate) || 1.0));
      const voice = pickVoice(voiceURI);
      if (voice) {
        utter.voice = voice;
        utter.lang = voice.lang;
      }

      const startedAt = performance.now();

      utter.onend = () =>
        finish({ durationMs: Math.max(600, performance.now() - startedAt), cancelled: false, error: false });
      utter.onerror = () =>
        finish({
          durationMs: Math.max(1200, Math.round((text.length * 160) / utter.rate)),
          cancelled: myToken !== activeToken,
          error: myToken === activeToken
        });

      const estimatedMs = Math.max(3500, Math.round((text.length * 220) / utter.rate) + 2500);
      speechTimer = setTimeout(
        () => finish({ durationMs: Math.max(600, performance.now() - startedAt), cancelled: false, error: false }),
        estimatedMs
      );

      try {
        window.speechSynthesis.speak(utter);
      } catch {
        finish({
          durationMs: Math.max(1200, Math.round((text.length * 160) / utter.rate)),
          cancelled: false,
          error: true
        });
      }
    };

    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
        speechTimer = setTimeout(startSpeech, 35);
      } else {
        startSpeech();
      }
    } catch {
      finish({ durationMs: 1400, cancelled: false, error: true });
    }
  });
}

/**
 * Play a sequence of `{ text, audioKey, pauseAfterMs?, mediaTitle?, mediaArtist? }` (or plain strings)
 * with optional live looping and MediaSession previous/next track jumping.
 */
export async function playSequence(
  items,
  {
    rate = 1.0,
    voiceURI = '',
    pauseMs = 420,
    loopPauseMs = 1300,
    shouldLoop = false,
    pauseable = false,
    jumpByGroup = false,
    onPauseChange = null,
    media = null,
    onIndex = null,
    onDone = null
  } = {}
) {
  stopAudio();
  const myToken = activeToken;
  if (!items.length) {
    if (onDone) onDone({ cancelled: false, error: false });
    return;
  }

  if (pauseable) {
    seqPauseState = { token: myToken, paused: false, resumeWaiters: new Set(), onPauseChange };
  }

  const isLooping = () => (typeof shouldLoop === 'function' ? Boolean(shouldLoop()) : Boolean(shouldLoop));

  // Build scene/group start indices for scene-level Next/Prev skipping (used by Radio).
  const groupStarts = [];
  if (jumpByGroup) {
    let lastGroup = null;
    items.forEach((entry, idx) => {
      const gid = entry?.sceneId ?? idx;
      if (gid !== lastGroup) {
        groupStarts.push(idx);
        lastGroup = gid;
      }
    });
  }

  let i = 0;
  let pendingJump = null;

  const jumpTo = delta => {
    if (myToken !== activeToken) return;
    if (seqPauseState && seqPauseState.token === myToken && seqPauseState.paused) {
      seqPauseState.paused = false;
      seqPauseState.onPauseChange?.(false);
    }
    if (jumpByGroup && groupStarts.length > 1) {
      let gIdx = 0;
      for (let g = 0; g < groupStarts.length; g++) {
        if (groupStarts[g] <= i) gIdx = g;
      }
      const nextGroup = isLooping()
        ? (gIdx + delta + groupStarts.length) % groupStarts.length
        : Math.max(0, Math.min(groupStarts.length - 1, gIdx + delta));
      pendingJump = groupStarts[nextGroup];
    } else if (isLooping()) {
      pendingJump = (i + delta + items.length) % items.length;
    } else {
      pendingJump = Math.max(0, Math.min(items.length - 1, i + delta));
    }
    flushWaiters();
  };

  const canSkip = jumpByGroup ? groupStarts.length > 1 : items.length > 1;

  const applyMediaFor = entry => {
    if (!media) return;
    setMediaSession({
      ...media,
      title: entry?.mediaTitle || media.title,
      artist: entry?.mediaArtist || media.artist,
      playbackState: seqPauseState?.paused ? 'paused' : 'playing',
      onPlay: pauseable ? () => resumeSequence() : null,
      onPause: pauseable ? () => pauseSequence() : null,
      onPrev: canSkip ? () => jumpTo(-1) : null,
      onNext: canSkip ? () => jumpTo(1) : null
    });
  };

  let hadError = false;
  let lastMediaTitle = null;

  while (i < items.length) {
    if (myToken !== activeToken) return;
    if (pauseable && seqPauseState?.paused) {
      const resumed = await waitWhilePaused(myToken);
      if (myToken !== activeToken) return;
      if (pendingJump !== null) {
        i = pendingJump;
        pendingJump = null;
        continue;
      }
      if (!resumed) return;
    }
    pendingJump = null;
    if (onIndex) onIndex(i);
    const entry = typeof items[i] === 'string' ? { text: items[i], audioKey: '' } : items[i];

    const nextTitle = entry.mediaTitle || media?.title || '';
    if (media && nextTitle !== lastMediaTitle) {
      lastMediaTitle = nextTitle;
      applyMediaFor(entry);
    }

    const res = await speakJa(entry.text, { audioKey: entry.audioKey || '', rate, voiceURI, token: myToken });

    if (myToken !== activeToken) return;
    if (pendingJump !== null) {
      i = pendingJump;
      continue;
    }
    if (res.cancelled) return;
    if (res.error) {
      hadError = true;
      break;
    }

    const atEnd = i === items.length - 1;
    if (!atEnd || isLooping()) {
      const gap = atEnd ? loopPauseMs : entry.pauseAfterMs ?? pauseMs;
      const ok = await waitMs(gap, myToken);
      if (myToken !== activeToken) return;
      if (pendingJump !== null) {
        i = pendingJump;
        continue;
      }
      if (!ok) return;
      if (pauseable && seqPauseState?.paused) {
        const resumed = await waitWhilePaused(myToken);
        if (myToken !== activeToken) return;
        if (pendingJump !== null) {
          i = pendingJump;
          pendingJump = null;
          continue;
        }
        if (!resumed) return;
      }
    }

    if (atEnd && isLooping()) {
      i = 0;
    } else {
      i++;
    }
  }

  if (myToken === activeToken) {
    seqPauseState = null;
    clearMediaSession();
    if (onDone) onDone({ cancelled: false, error: hadError });
  }
}

/**
 * Shadowing loop:
 * 1. Plays the Japanese line (`phase: 'listen'`)
 * 2. Runs a timed pause (`phase: 'speak'`, updating progress 0..1) so the user repeats it out loud
 * 3. Finishes (`phase: 'done'`)
 */
export async function runShadowOnce(text, { audioKey = '', rate = 1.0, voiceURI = '', onPhase = null } = {}) {
  stopAudio();
  const myToken = activeToken;

  if (onPhase) onPhase({ phase: 'listen', progress: 0, remaining: 0 });
  const res = await speakJa(text, { audioKey, rate, voiceURI, token: myToken });
  if (res.cancelled || myToken !== activeToken) return;

  const baseDuration = res.durationMs || Math.max(1200, (text || '').length * 150);
  const pauseMs = Math.max(2200, Math.min(8000, Math.round(baseDuration * 1.35 + 750)));
  const start = performance.now();

  await new Promise(resolve => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      unregister();
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      resolve();
    };
    const unregister = registerWaiter(finish);

    const tick = now => {
      if (settled || myToken !== activeToken) {
        finish();
        return;
      }
      const elapsed = now - start;
      const progress = Math.min(1, elapsed / pauseMs);
      const remaining = Math.max(0, Math.ceil((pauseMs - elapsed) / 1000));
      if (onPhase) onPhase({ phase: 'speak', progress, remaining });
      if (progress >= 1) {
        finish();
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
  });

  if (myToken === activeToken && onPhase) {
    onPhase({ phase: 'done', progress: 1, remaining: 0 });
  }
}

/* ---------- Offline Audio Caching Helpers (Phase C4) ---------- */

export function getSceneAudioUrls(scene) {
  if (!scene || !hasNeuralAudio()) return [];
  const urls = new Set();
  const addKey = key => {
    if (audioManifest[key]) urls.add(audioManifest[key]);
  };
  const addBreakdowns = list => {
    for (const bd of list || []) {
      if (bd?.surface) addKey(audioKeys.textKey(bd.surface));
    }
  };

  if (scene.mode === 'vibes') {
    (scene.lines || []).forEach((line, idx) => {
      addKey(audioKeys.lineKey(scene.id, idx));
      addBreakdowns(line.breakdown);
    });
  } else if (scene.mode === 'speak') {
    (scene.turns || []).forEach((turn, idx) => {
      addKey(audioKeys.promptKey(scene.id, idx));
      addBreakdowns(turn.promptBreakdown);
      (turn.replies || []).forEach(rep => {
        addKey(audioKeys.replyKey(scene.id, idx, rep.id));
        addKey(audioKeys.textKey(toPlain(rep.jp)));
        addBreakdowns(rep.breakdown);
      });
    });
  }

  return [...urls];
}

export function getAllAudioUrls() {
  return [...new Set(Object.values(audioManifest))];
}

export function getOfflineAudioUrls(scenes, vault = []) {
  const urls = new Set();
  for (const scene of scenes || []) {
    for (const u of getSceneAudioUrls(scene)) urls.add(u);
  }
  for (const item of vault || []) {
    const key = item?.surface ? audioKeys.textKey(item.surface) : '';
    if (key && audioManifest[key]) urls.add(audioManifest[key]);
  }
  return [...urls];
}

export function getAudioUrlsBytes(urls) {
  let bytes = 0;
  for (const u of urls || []) {
    bytes += Number(audioSizes[u]) || 0;
  }
  return bytes;
}

function absoluteUrl(rel) {
  try {
    return new URL(rel, window.location.href).href;
  } catch {
    return rel;
  }
}

export async function isAllAudioCached(urls = getAllAudioUrls()) {
  if (typeof caches === 'undefined') return false;
  if (!urls || !urls.length) return false;
  try {
    const cache = await caches.open(AUDIO_CACHE_NAME);
    const keys = await cache.keys();
    const cachedSet = new Set(keys.map(k => k.url));
    return urls.every(rel => cachedSet.has(absoluteUrl(rel)));
  } catch {
    return false;
  }
}

export async function prefetchAudioUrls(urls, { onProgress = null, concurrency = 4 } = {}) {
  if (typeof caches === 'undefined' || !urls.length) {
    return { cached: 0, failed: 0 };
  }
  const cache = await caches.open(AUDIO_CACHE_NAME);
  let done = 0;
  let failed = 0;
  let cursor = 0;

  const worker = async () => {
    while (cursor < urls.length) {
      const rel = urls[cursor++];
      const abs = absoluteUrl(rel);
      try {
        const hit = await cache.match(abs);
        if (!hit) {
          const res = await fetch(new Request(abs, { mode: 'same-origin' }));
          if (res.status === 200) {
            await cache.put(abs, res);
          } else {
            failed++;
          }
        }
      } catch {
        failed++;
      }
      done++;
      if (onProgress) onProgress(done / urls.length);
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, worker));
  return { cached: done - failed, failed };
}
