import { esc } from '../jp.js';
import { getState, isSceneCompleted, pickTodaysScene } from '../state.js';
import { getJaVoices, hasNeuralAudio, isSpeechSupported } from '../audio.js';
import { catClass } from './components.js';

function modeLabel(mode) {
  return mode === 'vibes' ? 'Vibes → Decode' : 'Speak in Japan';
}

export function renderHome(scenes, ui) {
  const state = getState();
  const today = ui.todayOverrideId
    ? scenes.find(s => s.id === ui.todayOverrideId) || pickTodaysScene(scenes)
    : pickTodaysScene(scenes);

  const completedCount = Object.keys(state.completed).length;
  const vaultPreview = state.vault.slice(0, 3);

  const picks = ['japan', 'watches', 'vtuber']
    .map(cat =>
      scenes.find(s => s.category === cat && (!today || s.id !== today.id)) ||
      scenes.find(s => s.category === cat)
    )
    .filter(Boolean);

  const voices = getJaVoices();
  const speechOk = isSpeechSupported();
  const neuralReady = hasNeuralAudio();

  return `
    <section class="hero-card ${today ? catClass(today.category) : ''}">
      <div class="hero-top">
        <span class="eyebrow">Today’s 2-min scene</span>
        ${today ? `<span class="pill ${catClass(today.category)}">${esc(today.vibeTag)} · ${today.minutes} min</span>` : ''}
      </div>
      ${
        today
          ? `
            <h1 class="hero-title">${esc(today.title)}</h1>
            <p class="hero-sub">${esc(today.subtitle)}</p>
            <p class="hero-context">${esc(today.context)}</p>
            <div class="hero-actions">
              <button type="button" class="btn primary lg" data-act="openScene" data-id="${esc(today.id)}">
                ${today.mode === 'vibes' ? 'Start Listening' : 'Start Roleplay'} →
              </button>
              <button type="button" class="btn ghost" data-act="shuffleToday">Different vibe</button>
            </div>
          `
          : `<p class="muted">No scenes loaded yet.</p>`
      }
      <div class="hero-foot">
        <span class="zero-guilt-note">
          ${
            completedCount === 0
              ? 'Zero backlog. Just 2 minutes of real Japanese.'
              : `${completedCount} ${completedCount === 1 ? 'scene' : 'scenes'} played so far · Zero overdue piles.`
          }
        </span>
      </div>
    </section>

    <section class="section">
      <div class="section-head">
        <h2>Pick your mood</h2>
        <button type="button" class="link-btn" data-act="nav" data-view="scenes">All ${scenes.length} scenes →</button>
      </div>
      <div class="mood-grid">
        ${picks
          .map(
            s => `
          <button type="button" class="mood-card ${catClass(s.category)}" data-act="openScene" data-id="${esc(s.id)}">
            <div class="mood-meta">
              <span class="pill sm ${catClass(s.category)}">${esc(s.vibeTag)}</span>
              ${isSceneCompleted(s.id) ? '<span class="played-dot" title="Played">✓</span>' : ''}
            </div>
            <strong>${esc(s.title)}</strong>
            <span class="mood-mode">${modeLabel(s.mode)} · ${s.minutes} min</span>
          </button>
        `
          )
          .join('')}
      </div>
    </section>

    <section class="section">
      <div class="section-head">
        <h2>Your Phrase Vault</h2>
        ${
          state.vault.length
            ? `<button type="button" class="link-btn" data-act="nav" data-view="vault">Open Vault (${state.vault.length}) →</button>`
            : ''
        }
      </div>
      ${
        vaultPreview.length
          ? `
            <div class="vault-mini-list">
              ${vaultPreview
                .map(
                  item => `
                <div class="vault-mini-row">
                  <div class="vault-mini-text">
                    <span class="jp-term" lang="ja">${esc(item.surface)}</span>
                    <span class="muted small">${esc(item.meaning)}</span>
                  </div>
                  <button type="button" class="icon-btn" data-act="speakText" data-text="${esc(item.surface)}" aria-label="Play ${esc(item.surface)}">🔊</button>
                </div>
              `
                )
                .join('')}
            </div>
          `
          : `
            <div class="empty-soft">
              <p>No forced vocab lists here. Whenever you tap a slang phrase or contraction you like inside a scene, hit <strong>★ Save</strong> and it collects here.</p>
            </div>
          `
      }
    </section>

    <details class="prefs-card" id="prefs-card" ${ui.prefsOpen ? 'open' : ''}>
      <summary>Audio &amp; Reading Preferences</summary>
      <div class="prefs-body">
        <div class="pref-row">
          <div>
            <strong>Appearance</strong>
            <p class="muted small">Match device or lock Light / Dark mode</p>
          </div>
          <div class="seg three" role="group" aria-label="Appearance">
            ${[
              ['auto', 'Auto'],
              ['light', 'Light'],
              ['dark', 'Dark']
            ]
              .map(
                ([val, label]) => `
              <button type="button" data-act="setTheme" data-val="${val}" aria-pressed="${(state.settings.theme || 'auto') === val}">${label}</button>
            `
              )
              .join('')}
          </div>
        </div>

        <div class="pref-row">
          <div>
            <strong>Furigana</strong>
            <p class="muted small">Readings above kanji inside scenes</p>
          </div>
          <div class="seg" role="group" aria-label="Furigana">
            <button type="button" data-act="setFuri" data-val="1" aria-pressed="${state.settings.furi}">On</button>
            <button type="button" data-act="setFuri" data-val="0" aria-pressed="${!state.settings.furi}">Off</button>
          </div>
        </div>

        <div class="pref-row">
          <div>
            <strong>Audio-First Vibes</strong>
            <p class="muted small">Hide Japanese lines first so you listen by ear</p>
          </div>
          <div class="seg" role="group" aria-label="Audio-first vibes">
            <button type="button" data-act="setVibesFirst" data-val="1" aria-pressed="${state.settings.vibesAudioFirst}">On</button>
            <button type="button" data-act="setVibesFirst" data-val="0" aria-pressed="${!state.settings.vibesAudioFirst}">Off</button>
          </div>
        </div>

        <div class="pref-row">
          <div>
            <strong>Speed Dial</strong>
            <p class="muted small">Chill vs. natural fast conversational pace</p>
          </div>
          <div class="seg three" role="group" aria-label="Speech speed">
            ${[
              [0.85, 'Chill'],
              [1.0, 'Normal'],
              [1.15, 'Fast']
            ]
              .map(
                ([val, label]) => `
              <button type="button" data-act="setRate" data-val="${val}" aria-pressed="${Math.abs(state.settings.rate - val) < 0.03}">${label}</button>
            `
              )
              .join('')}
          </div>
        </div>

        ${
          neuralReady
            ? `
              <div class="pref-row">
                <div>
                  <strong>Voice Engine</strong>
                  <p class="muted small">Neural Japanese voices active (multi-speaker MP3 · pocket-ready)</p>
                </div>
                <button type="button" class="btn sm" data-act="speakText" data-text="めっちゃ自然な日本語、ペラペラになろう！">Test Neural</button>
              </div>
            `
            : ''
        }

        ${
          speechOk
            ? `
              <div class="pref-row stack-sm">
                <div>
                  <strong>${neuralReady ? 'Fallback Browser Voice' : 'Japanese Voice'}</strong>
                  <p class="muted small">${
                    voices.length
                      ? neuralReady
                        ? 'Used only when an uncached phrase has no MP3'
                        : 'Pick whichever device voice sounds most natural'
                      : 'Loading device Japanese voices (or none installed yet).'
                  }</p>
                </div>
                ${
                  voices.length
                    ? `
                      <div class="voice-controls">
                        <select class="select" data-change="setVoice" aria-label="Japanese voice">
                          <option value="">Auto (${esc(voices[0].name)})</option>
                          ${voices
                            .map(
                              v =>
                                `<option value="${esc(v.voiceURI)}" ${
                                  state.settings.voiceURI === v.voiceURI ? 'selected' : ''
                                }>${esc(v.name)}</option>`
                            )
                            .join('')}
                        </select>
                        <button type="button" class="btn sm" data-act="speakText" data-text="めっちゃ自然な日本語、ペラペラになろう！">Test</button>
                      </div>
                    `
                    : ''
                }
              </div>
            `
            : `<p class="muted small">Speech synthesis is not available in this browser, so fallback audio will be silent.</p>`
        }
      </div>
    </details>
  `;
}
