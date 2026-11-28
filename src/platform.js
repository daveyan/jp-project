// Theme, PWA platform detection, persistent storage, idle audio prefetch,
// install prompt, and safe service-worker update banner.

import { getState } from './state.js';
import { getSceneAudioUrls, prefetchAudioUrls } from './audio.js';
import { ui, showToast, showUpdateBanner } from './ui.js';

let deferredInstallPrompt = null;
let waitingSw = null;
let persistRequested = false;
let reloadRequested = false;
let swReloading = false;

/* ---------- Theme ---------- */

export function isDarkEffective(theme) {
  if (theme === 'dark') return true;
  if (theme === 'light') return false;
  return Boolean(
    typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
  );
}

export function applyTheme() {
  const dark = isDarkEffective(getState().settings.theme || 'auto');
  const root = document.documentElement;
  if (root && root.dataset) {
    root.dataset.theme = dark ? 'dark' : 'light';
  }
  const themeToggleEl = document.getElementById('theme-toggle');
  if (themeToggleEl) {
    themeToggleEl.textContent = dark ? '☀️' : '🌙';
    themeToggleEl.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
    themeToggleEl.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
  }
  const themeColorMeta = document.getElementById('theme-color-meta');
  if (themeColorMeta) {
    themeColorMeta.setAttribute('content', dark ? '#141311' : '#f6f4ef');
  }
}

/* ---------- Platform & Storage ---------- */

export function detectPlatform() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
  ui.isStandalone = Boolean(
    (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches) ||
      navigator.standalone === true
  );
  const ua = navigator.userAgent || '';
  ui.isIosSafari =
    /iP(hone|ad|od)/i.test(ua) &&
    /Safari/i.test(ua) &&
    !/CriOS|FxiOS|EdgiOS/i.test(ua) &&
    navigator.standalone === false;

  try {
    if (typeof navigator.canShare === 'function' && typeof File !== 'undefined') {
      const probe = new File(['{}'], 'probe.json', { type: 'application/json' });
      ui.canShareBackup = navigator.canShare({ files: [probe] });
    }
  } catch {
    ui.canShareBackup = false;
  }
}

export async function refreshStorageInfo(onRender) {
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
    if (ui.view === 'home' && ui.prefsOpen && onRender) onRender();
  } catch {
    // Ignore unsupported storage APIs
  }
}

export async function requestPersistentStorageOnce(onRender) {
  if (persistRequested || ui.storagePersisted) return;
  persistRequested = true;
  try {
    if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
      const granted = await navigator.storage.persist();
      if (granted) {
        ui.storagePersisted = true;
        if (ui.view === 'home' && ui.prefsOpen && onRender) onRender();
      }
    }
  } catch {
    // Ignore
  }
}

/* ---------- Idle Scene Audio Prefetch ---------- */

function scheduleIdle(fn) {
  if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(fn, { timeout: 2000 });
  } else {
    setTimeout(fn, 600);
  }
}

export function prefetchSceneAudio(scene, onRender) {
  const urls = getSceneAudioUrls(scene);
  if (!urls.length) return;
  scheduleIdle(() => {
    prefetchAudioUrls(urls, { concurrency: 2 }).then(() => refreshStorageInfo(onRender));
  });
}

/* ---------- Quiet Install Prompt ---------- */

export function initInstallHandlers(onRender) {
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredInstallPrompt = event;
    ui.canInstall = true;
    if (ui.view === 'home' && ui.prefsOpen && onRender) onRender();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    ui.canInstall = false;
    ui.isStandalone = true;
    if (ui.view === 'home' && ui.prefsOpen && onRender) onRender();
  });
}

export async function promptInstallApp(onRender) {
  if (!deferredInstallPrompt) return;
  try {
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    if (choice && choice.outcome === 'accepted') {
      ui.canInstall = false;
      deferredInstallPrompt = null;
      if (onRender) onRender();
    }
  } catch {
    // Ignore prompt errors
  }
}

/* ---------- Service Worker & Calm Update Banner ---------- */

export function maybeShowUpdatePrompt() {
  if (!waitingSw) return;
  if (ui.isPlayingFull || ui.isPlayingRadio || ui.isShufflingVault) {
    // Never interrupt active audio playback; surface the banner once playback stops.
    ui.updateWaiting = true;
    return;
  }
  ui.updateWaiting = true;
  showUpdateBanner('New version ready', () => {
    reloadRequested = true;
    if (waitingSw) {
      waitingSw.postMessage({ type: 'SKIP_WAITING' });
    } else {
      window.location.reload();
    }
  });
}

export function registerServiceWorker() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const host = window.location?.hostname || '';
  const search = window.location?.search || '';
  const isLocal = host === 'localhost' || host === '127.0.0.1';
  if (isLocal && !search.includes('sw=1')) return;

  const hadControllerAtBoot = Boolean(navigator.serviceWorker.controller);

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Only reload the tab that explicitly clicked Reload.
    // First-visit activation (hadControllerAtBoot === false) never reloads.
    if (reloadRequested) {
      if (swReloading) return;
      swReloading = true;
      window.location.reload();
      return;
    }
    if (hadControllerAtBoot) {
      showToast('Updated · Reload when ready');
    }
  });

  navigator.serviceWorker
    .register('./sw.js', { scope: './' })
    .then(reg => {
      if (reg.waiting) {
        waitingSw = reg.waiting;
        maybeShowUpdatePrompt();
      }
      reg.addEventListener('updatefound', () => {
        const installing = reg.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            waitingSw = installing;
            maybeShowUpdatePrompt();
          }
        });
      });
    })
    .catch(() => {
      // Ignore SW registration failure (e.g. insecure origin).
    });
}
