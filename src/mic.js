// Local Mic Check (MediaRecorder) — stays 100% in browser memory, never uploaded.

const recordings = new Map(); // targetKey -> { url, durationSec }

let activeRecorder = null;
let activeStream = null;
let activeKey = null;
let startToken = 0;
let autoStopTimer = null;
let micAudioEl = null;
let micPlayResolve = null;

export function isMicSupported() {
  return Boolean(
    typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function' &&
      typeof window !== 'undefined' &&
      typeof window.MediaRecorder !== 'undefined'
  );
}

function pickMimeType() {
  if (typeof window === 'undefined' || !window.MediaRecorder || typeof window.MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/mp4',
    'audio/webm',
    'audio/ogg;codecs=opus'
  ];
  return candidates.find(t => window.MediaRecorder.isTypeSupported(t)) || '';
}

function releaseStream() {
  if (activeStream) {
    try {
      activeStream.getTracks().forEach(track => track.stop());
    } catch {
      // Ignore track stop errors
    }
    activeStream = null;
  }
}

export function getRecordingKey() {
  return activeKey;
}

export function isRecording() {
  return activeKey !== null;
}

export function hasRecording(targetKey) {
  return recordings.has(targetKey);
}

export function getRecording(targetKey) {
  return recordings.get(targetKey) || null;
}

export function stopMicPlayback() {
  if (micAudioEl) {
    try {
      micAudioEl.pause();
      micAudioEl.currentTime = 0;
      micAudioEl.onended = null;
      micAudioEl.onerror = null;
    } catch {
      // Ignore
    }
  }
  if (micPlayResolve) {
    const fn = micPlayResolve;
    micPlayResolve = null;
    fn({ cancelled: true });
  }
}

export function stopRecording() {
  startToken++;
  clearTimeout(autoStopTimer);
  autoStopTimer = null;
  if (activeRecorder && activeRecorder.state !== 'inactive') {
    try {
      activeRecorder.stop();
    } catch {
      releaseStream();
      activeRecorder = null;
      activeKey = null;
    }
  } else {
    releaseStream();
    activeRecorder = null;
    activeKey = null;
  }
}

export async function startRecording(targetKey, { maxMs = 15000, onStart = null, onStop = null, onError = null } = {}) {
  if (!isMicSupported()) {
    if (onError) onError('Microphone recording isn’t supported in this browser.');
    return false;
  }

  stopMicPlayback();
  if (activeRecorder) {
    stopRecording();
  }

  const myToken = ++startToken;

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    if (myToken !== startToken) return false;
    const denied = err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError');
    if (onError) {
      onError(denied ? 'Mic permission denied — allow mic access to record.' : 'Could not access microphone.');
    }
    return false;
  }

  // If user stopped, navigated away, or started another recording while permission prompt was open:
  if (myToken !== startToken) {
    try {
      stream.getTracks().forEach(t => t.stop());
    } catch {
      // Ignore
    }
    return false;
  }

  const mimeType = pickMimeType();
  let recorder;
  try {
    recorder = mimeType ? new window.MediaRecorder(stream, { mimeType }) : new window.MediaRecorder(stream);
  } catch {
    releaseStream();
    stream.getTracks().forEach(t => t.stop());
    if (onError) onError('Could not initialize audio recorder.');
    return false;
  }

  activeStream = stream;
  activeRecorder = recorder;
  activeKey = targetKey;

  const chunks = [];
  const startedAt = performance.now();

  recorder.ondataavailable = e => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  recorder.onstop = () => {
    clearTimeout(autoStopTimer);
    autoStopTimer = null;
    releaseStream();
    const finishedKey = activeKey;
    activeRecorder = null;
    activeKey = null;

    if (chunks.length) {
      const prev = recordings.get(finishedKey);
      if (prev && prev.url) {
        try {
          URL.revokeObjectURL(prev.url);
        } catch {
          // Ignore
        }
      }
      const blob = new Blob(chunks, { type: recorder.mimeType || mimeType || 'audio/webm' });
      const url = URL.createObjectURL(blob);
      const durationSec = Math.max(0.4, (performance.now() - startedAt) / 1000);
      recordings.set(finishedKey, { url, durationSec });
      if (onStop) onStop({ targetKey: finishedKey, url, durationSec });
    } else if (onStop) {
      onStop({ targetKey: finishedKey, url: null, durationSec: 0 });
    }
  };

  recorder.onerror = () => {
    clearTimeout(autoStopTimer);
    releaseStream();
    activeRecorder = null;
    activeKey = null;
    if (onError) onError('Recording failed — try again.');
  };

  recorder.start();
  if (onStart) onStart(targetKey);

  autoStopTimer = setTimeout(() => {
    if (activeRecorder === recorder && recorder.state !== 'inactive') {
      stopRecording();
    }
  }, maxMs);

  return true;
}

export function playRecording(targetKey) {
  const rec = recordings.get(targetKey);
  if (!rec || !rec.url || typeof Audio === 'undefined') {
    return Promise.resolve({ cancelled: true });
  }
  stopMicPlayback();

  if (!micAudioEl) {
    micAudioEl = new Audio();
  }

  return new Promise(resolve => {
    micPlayResolve = resolve;
    const done = cancelled => {
      if (micPlayResolve !== resolve) return;
      micPlayResolve = null;
      micAudioEl.onended = null;
      micAudioEl.onerror = null;
      resolve({ cancelled });
    };

    micAudioEl.src = rec.url;
    micAudioEl.onended = () => done(false);
    micAudioEl.onerror = () => done(true);
    try {
      const p = micAudioEl.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => done(true));
      }
    } catch {
      done(true);
    }
  });
}

export function clearAllRecordings() {
  stopRecording();
  stopMicPlayback();
  for (const rec of recordings.values()) {
    if (rec && rec.url) {
      try {
        URL.revokeObjectURL(rec.url);
      } catch {
        // Ignore
      }
    }
  }
  recordings.clear();
}
