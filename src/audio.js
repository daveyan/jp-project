// Hybrid audio engine:
// 1. Reuses a single HTMLAudioElement for Neural TTS MP3s (iOS Safari autoplay-safe across lines).
// 2. Gracefully falls back to browser speechSynthesis when uncached.
// 3. Guarantees every async wait settles on stopAudio() so UI never freezes.
// 4. Exposes MediaSession controls for pocket / lock-screen listening.

const HAS_SPEECH =
  typeof window !== 'undefined' &&
  'speechSynthesis' in window &&
  typeof window.SpeechSynthesisUtterance !== 'undefined';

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
let manifestLoaded = false;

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
    const res = await fetch('./audio/manifest.json', { cache: 'no-cache' });
    if (res.ok) {
      const data = await res.json();
      if (data && typeof data === 'object') {
        audioManifest = data;
      }
    }
  } catch {
    // Manifest is optional; browser speechSynthesis acts as fallback.
  }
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

export function setMediaSession({ title = 'PeraPera', artist = 'Japanese Listening', onStop = null } = {}) {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  try {
    if (typeof window !== 'undefined' && 'MediaMetadata' in window) {
      navigator.mediaSession.metadata = new window.MediaMetadata({
        title,
        artist,
        album: 'PeraPera'
      });
    }
    navigator.mediaSession.playbackState = 'playing';
    navigator.mediaSession.setActionHandler('pause', () => {
      if (onStop) onStop();
      else stopAudio();
    });
    navigator.mediaSession.setActionHandler('stop', () => {
      if (onStop) onStop();
      else stopAudio();
    });
  } catch {
    // Ignore browsers with partial MediaSession support.
  }
}

export function clearMediaSession() {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.playbackState = 'none';
    navigator.mediaSession.setActionHandler('pause', null);
    navigator.mediaSession.setActionHandler('stop', null);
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

export function stopAudio() {
  activeToken++;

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

  // Settle every pending promise cleanly so callers never hang.
  const waiters = [...cancelWaiters];
  cancelWaiters.clear();
  for (const settle of waiters) {
    try {
      settle();
    } catch {
      // Ignore
    }
  }

  clearMediaSession();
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

  // 1. Try pre-generated neural MP3 first (synchronously calling audio.play() inside user gesture)
  const mp3Url = resolveMp3Url(text, audioKey);
  if (mp3Url) {
    const mp3Res = await playMp3(mp3Url, { rate, token: myToken });
    if (mp3Res.ok || mp3Res.cancelled) {
      return { durationMs: mp3Res.durationMs, cancelled: mp3Res.cancelled, error: false };
    }
    // If MP3 failed to load/play, gracefully fall through to speechSynthesis.
  }

  // 2. Fallback: browser speechSynthesis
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
 * Play a sequence of `{ text, audioKey }` (or plain strings) with a natural pause between them.
 */
export async function playSequence(
  items,
  { rate = 1.0, voiceURI = '', pauseMs = 420, media = null, onIndex = null, onDone = null } = {}
) {
  stopAudio();
  const myToken = activeToken;

  if (media) {
    setMediaSession(media);
  }

  let hadError = false;

  for (let i = 0; i < items.length; i++) {
    if (myToken !== activeToken) return;
    if (onIndex) onIndex(i);
    const entry = typeof items[i] === 'string' ? { text: items[i], audioKey: '' } : items[i];
    const res = await speakJa(entry.text, { audioKey: entry.audioKey || '', rate, voiceURI, token: myToken });
    if (res.cancelled || myToken !== activeToken) return;
    if (res.error) {
      hadError = true;
      break;
    }
    if (i < items.length - 1) {
      const ok = await waitMs(pauseMs, myToken);
      if (!ok || myToken !== activeToken) return;
    }
  }

  if (myToken === activeToken) {
    clearMediaSession();
    if (onDone) onDone({ cancelled: false, error: hadError });
  }
}

/**
 * Shadowing loop:
 * 1. Plays the Japanese line (`phase: 'listen'`)
 * 2. Runs a timed pause (`phase: 'speak'`, updating progress 0..1) so the user repeats it out loud
 *    (even if audio errored, still runs the speaking pause so the user can shadow from the text)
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
