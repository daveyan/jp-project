import { CATEGORIES, getPatternById } from '../../data/index.js';
import { esc } from '../jp.js';
import { isSceneCompleted } from '../state.js';
import { catClass } from './components.js';

export function renderScenes(scenes, ui) {
  const cat = ui.categoryFilter || 'all';
  const mode = ui.modeFilter || 'all';
  const patId = ui.patternFilter || null;
  const activePattern = patId ? getPatternById(patId) : null;

  const filtered = scenes.filter(s => {
    if (cat !== 'all' && s.category !== cat) return false;
    if (mode !== 'all' && s.mode !== mode) return false;
    if (patId && !(s.patterns || []).includes(patId)) return false;
    return true;
  });

  // Vibes scenes available for continuous background radio under the current filter
  const radioScenes = scenes.filter(
    s =>
      s.mode === 'vibes' &&
      (cat === 'all' || s.category === cat) &&
      (!patId || (s.patterns || []).includes(patId))
  );
  const radioMins = radioScenes.reduce((sum, s) => sum + (Number(s.minutes) || 2), 0);
  const catLabel = CATEGORIES.find(c => c.id === cat)?.label || 'All Vibes';

  return `
    <section class="page-head">
      <h1>Scenes</h1>
      <p class="muted">Short hits and 5-minute podcasts of real spoken Japanese. Jump into whatever sounds fun right now.</p>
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
        ${
          activePattern
            ? `<button type="button" class="chip sm is-on" data-act="clearPatternFilter">Pattern: <span lang="ja">${esc(activePattern.label)}</span> ✕</button>`
            : ''
        }
      </div>
    </div>

    ${
      radioScenes.length && mode !== 'speak'
        ? `
          <section class="radio-card${ui.isPlayingRadio ? ' is-playing' : ''}">
            <div class="radio-info">
              <span class="eyebrow">Background Radio · 🔁 Continuous Loop</span>
              ${
                ui.isPlayingRadio
                  ? `
                    <strong>${ui.radioPaused ? 'Paused' : 'Now playing'}: ${esc(ui.radioSceneTitle)}</strong>
                    <span class="muted small">Line ${ui.radioLineNum} of ${ui.radioLineTotal} · Keeps playing with screen off</span>
                  `
                  : `
                    <strong>Loop ${esc(catLabel)} audio (~${radioMins} min)</strong>
                    <span class="muted small">Plays all ${radioScenes.length} listening episodes back-to-back in your headphones.</span>
                  `
              }
            </div>
            <div class="radio-actions">
              ${
                ui.isPlayingRadio
                  ? `
                    <button type="button" class="btn sm" data-act="toggleRadioPause">${ui.radioPaused ? '▶ Resume' : '⏸ Pause'}</button>
                    <button type="button" class="btn danger sm" data-act="stopAudio">■ Stop</button>
                    ${
                      ui.radioSceneId
                        ? `<button type="button" class="btn ghost sm" data-act="openRadioScene" data-id="${esc(ui.radioSceneId)}">Open text →</button>`
                        : ''
                    }
                  `
                  : `<button type="button" class="btn primary sm" data-act="playRadio">🎧 Start Radio</button>`
              }
            </div>
          </section>
        `
        : ''
    }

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
                      ${s.level ? `<span class="level-pill">${esc(s.level)}</span>` : ''}
                      ${s.status === 'draft' ? `<span class="level-pill">Draft</span>` : ''}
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
