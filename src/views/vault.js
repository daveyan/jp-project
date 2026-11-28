import { SCENES, getSceneById, getPatternById } from '../../data/index.js';
import { esc } from '../jp.js';
import { getState, isSceneCompleted } from '../state.js';
import { renderPitchSection } from './pitch-view.js';

function getMetPatterns() {
  const counts = new Map();
  for (const scene of SCENES) {
    if (!isSceneCompleted(scene.id)) continue;
    for (const pid of scene.patterns || []) {
      counts.set(pid, (counts.get(pid) || 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([id, count]) => ({ pattern: getPatternById(id), count }))
    .filter(x => Boolean(x.pattern))
    .sort((a, b) => b.count - a.count);
}

export function renderVault(ui) {
  const state = getState();
  const items = state.vault;
  const metPatterns = getMetPatterns();

  return `
    <section class="page-head">
      <div class="section-head">
        <div>
          <h1>Phrase Vault</h1>
          <p class="muted">Only the slang and spoken phrases you chose to keep. No due counts, no guilt.</p>
        </div>
        ${
          items.length
            ? ui.isShufflingVault
              ? `<button type="button" class="btn danger sm" data-act="stopAudio">■ Stop Audio</button>`
              : `<button type="button" class="btn primary sm" data-act="shuffleVault">▶ Audio Shuffle</button>`
            : ''
        }
      </div>
    </section>

    ${
      items.length
        ? `
          <div class="vault-list">
            ${items
              .map(
                (item, idx) => `
              <article class="vault-card${ui.playingVaultIdx === idx ? ' is-playing' : ''}">
                <div class="vault-card-head">
                  <div>
                    <span class="vault-surface" lang="ja">${esc(item.surface)}</span>
                    ${
                      item.reading && item.reading !== item.surface
                        ? `<span class="bd-reading" lang="ja">${esc(item.reading)}</span>`
                        : ''
                    }
                  </div>
                  <div class="bd-actions">
                    <button type="button" class="icon-btn" data-act="speakText" data-text="${esc(item.surface)}" aria-label="Play ${esc(item.surface)}">🔊</button>
                    <button type="button" class="icon-btn" data-act="removeVault" data-id="${esc(item.id)}" aria-label="Remove from Vault">✕</button>
                  </div>
                </div>
                <p class="bd-meaning">${esc(item.meaning)}</p>
                ${item.nuance ? `<p class="bd-nuance">${esc(item.nuance)}</p>` : ''}
                ${renderPitchSection(item.surface, { compact: true })}
                ${
                  item.sceneId && getSceneById(item.sceneId)
                    ? `<button type="button" class="link-btn tiny" data-act="openScene" data-id="${esc(item.sceneId)}">From: ${esc(item.sceneTitle || item.sceneId)} →</button>`
                    : item.sceneTitle
                    ? `<span class="muted tiny">From: ${esc(item.sceneTitle)}</span>`
                    : ''
                }
              </article>
            `
              )
              .join('')}
          </div>
        `
        : `
          <div class="empty-soft center">
            <p><strong>Your Vault is empty.</strong></p>
            <p class="muted">Play any 2-minute scene and tap ★ on phrases you actually want to use in Japan or recognize in clips.</p>
            <button type="button" class="btn primary sm" data-act="nav" data-view="home">Go to Today’s Scene →</button>
          </div>
        `
    }

    ${
      metPatterns.length
        ? `
          <section class="section">
            <div class="section-head">
              <h2>Patterns you’ve met</h2>
            </div>
            <div class="chip-row">
              ${metPatterns
                .map(
                  ({ pattern, count }) => `
                <button type="button" class="chip sm" data-act="filterPattern" data-val="${esc(pattern.id)}">
                  <span lang="ja">${esc(pattern.label)}</span>
                  <span class="muted tiny">· ${count} ${count === 1 ? 'scene' : 'scenes'}</span>
                </button>
              `
                )
                .join('')}
            </div>
          </section>
        `
        : ''
    }
  `;
}
