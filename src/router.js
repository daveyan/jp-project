// Hash router (#home, #scenes, #scene/<id>, #vault).
// Uses history.replaceState for top-level tab switches so Android's back gesture
// steps cleanly from a scene back to its list, and then exits.

import { getSceneById } from '../data/index.js';
import { ui, clearPlaybackState, initSceneState } from './ui.js';

export function createRouter(onRender, { onOpenScene = null } = {}) {
  let suppressNextHashChange = false;

  function setHash(nextHash, { replace = false } = {}) {
    if (window.location.hash === nextHash) return;
    if (replace && typeof history !== 'undefined' && typeof history.replaceState === 'function') {
      try {
        history.replaceState(null, '', nextHash);
        return;
      } catch {
        // Fallback to direct hash assignment if replaceState is restricted.
      }
    }
    suppressNextHashChange = true;
    window.location.hash = nextHash;
  }

  function navigate(view, { pushHash = true, preserveRadio = true } = {}) {
    clearPlaybackState({ preserveRadio });
    ui.view = view;
    ui.sceneId = null;
    ui.activeTokenKey = null;
    if (pushHash) setHash(`#${view}`, { replace: true });
    onRender();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function openScene(id, { pushHash = true, preserveRadio = false } = {}) {
    const scene = getSceneById(id);
    if (!scene) {
      navigate('home', { pushHash });
      return;
    }
    if (ui.view !== 'scene') {
      ui.prevListView = ui.view;
    }
    ui.view = 'scene';
    ui.sceneId = scene.id;
    initSceneState(scene, { preserveRadio });
    if (pushHash) setHash(`#scene/${scene.id}`, { replace: false });
    onRender();
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (onOpenScene) onOpenScene(scene);
  }

  function syncFromHash() {
    if (suppressNextHashChange) {
      suppressNextHashChange = false;
      return;
    }
    const raw = window.location.hash.replace(/^#/, '');
    if (!raw || raw === 'home') {
      if (ui.view !== 'home') navigate('home', { pushHash: false });
      else onRender();
      return;
    }
    if (raw === 'scenes' || raw === 'vault') {
      if (ui.view !== raw) navigate(raw, { pushHash: false });
      else onRender();
      return;
    }
    if (raw.startsWith('scene/')) {
      const id = raw.slice('scene/'.length);
      if (ui.view !== 'scene' || ui.sceneId !== id) {
        openScene(id, { pushHash: false });
      }
      return;
    }
    navigate('home', { pushHash: false });
  }

  return { navigate, openScene, syncFromHash };
}
