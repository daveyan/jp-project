// Hash router (#home, #scenes, #scene/<id>, #vault) without redundant double-renders.

import { getSceneById } from '../data/index.js';
import { ui, clearPlaybackState, initSceneState } from './ui.js';

export function createRouter(onRender) {
  let suppressNextHashChange = false;

  function setHash(nextHash) {
    if (window.location.hash === nextHash) return;
    suppressNextHashChange = true;
    window.location.hash = nextHash;
  }

  function navigate(view, { pushHash = true } = {}) {
    clearPlaybackState();
    ui.view = view;
    ui.sceneId = null;
    ui.activeTokenKey = null;
    if (pushHash) setHash(`#${view}`);
    onRender();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function openScene(id, { pushHash = true } = {}) {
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
    initSceneState(scene);
    if (pushHash) setHash(`#scene/${scene.id}`);
    onRender();
    window.scrollTo({ top: 0, behavior: 'instant' });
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
