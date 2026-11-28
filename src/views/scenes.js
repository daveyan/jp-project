import { CATEGORIES } from '../../data/index.js';
import { esc } from '../jp.js';
import { isSceneCompleted } from '../state.js';
import { catClass } from './components.js';

export function renderScenes(scenes, ui) {
  const cat = ui.categoryFilter || 'all';
  const mode = ui.modeFilter || 'all';

  const filtered = scenes.filter(s => {
    if (cat !== 'all' && s.category !== cat) return false;
    if (mode !== 'all' && s.mode !== mode) return false;
    return true;
  });

  return `
    <section class="page-head">
      <h1>Scenes</h1>
      <p class="muted">Short 2–3 minute hits of real spoken Japanese. Jump into whatever sounds fun right now.</p>
    </section>

    <div class="filter-bar">
      <div class="chip-row" role="group" aria-label="Filter by theme">
        ${CATEGORIES.map(
          c => `
          <button type="button" class="chip${cat === c.id ? ' is-on' : ''}" data-act="filterCat" data-val="${esc(c.id)}">
            ${esc(c.label)}
          </button>
        `
        ).join('')}
      </div>
      <div class="chip-row subtle" role="group" aria-label="Filter by mode">
        ${[
          ['all', 'All modes'],
          ['vibes', '🎧 Listen & Decode'],
          ['speak', '🎙 Roleplay & Shadow']
        ]
          .map(
            ([id, label]) => `
          <button type="button" class="chip sm${mode === id ? ' is-on' : ''}" data-act="filterMode" data-val="${id}">
            ${label}
          </button>
        `
          )
          .join('')}
      </div>
    </div>

    <div class="scene-list">
      ${
        filtered.length
          ? filtered
              .map(s => {
                const played = isSceneCompleted(s.id);
                return `
                  <article class="scene-card ${catClass(s.category)}">
                    <div class="scene-card-top">
                      <span class="pill ${catClass(s.category)}">${esc(s.vibeTag)}</span>
                      <span class="scene-mode-tag">${s.mode === 'vibes' ? '🎧 Vibes → Decode' : '🎙 Speak in Japan'}</span>
                      <span class="muted small">${s.minutes} min</span>
                      ${played ? '<span class="played-badge">✓ Played</span>' : ''}
                    </div>
                    <h2 class="scene-card-title">${esc(s.title)}</h2>
                    <p class="muted">${esc(s.subtitle)}</p>
                    <div class="scene-card-foot">
                      <button type="button" class="btn primary sm" data-act="openScene" data-id="${esc(s.id)}">
                        ${played ? 'Replay' : 'Open scene'} →
                      </button>
                    </div>
                  </article>
                `;
              })
              .join('')
          : `<div class="empty-soft"><p>No scenes match those filters yet.</p></div>`
      }
    </div>
  `;
}
