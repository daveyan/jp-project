import { esc } from '../jp.js';
import { getState, isSceneCompleted, pickTodaysScene } from '../state.js';
import { getJaVoices, hasNeuralAudio, isSpeechSupported } from '../audio.js';
import { catClass } from './components.js';

function modeLabel(mode) {
  return mode === 'vibes' ? 'Vibes → Decode' : 'Speak in Japan';
}

function formatShortDate(ts) {
  try {
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

export function renderHome(scenes, ui) {
  const state = getState();
  const today = ui.todayOverrideId
    ? scenes.find(s => s.id === ui.todayOverrideId) || pickTodaysScene(scenes)
    : pickTodaysScene(scenes);

  const completedCount = scenes.filter(s => Boolean(state.completed[s.id])).length;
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

  const exportedLabel = state.lastExportedAt ? `Last exported: ${formatShortDate(state.lastExportedAt)}` : '';

  return `
    <section class="hero-card ${today ? catClass(today.category) : ''}">
      <div class="hero-top">
        <span class="eyebrow">Today’s 2-min scene</span>
        ${
          today
            ? `<div class="hero-pills"><span class="pill ${catClass(today.category)}">${esc(today.vibeTag)} · ${today.minutes} min</span>${today.level ? `<span class="level-pill">${esc(today.level)}</span>` : ''}${today.status === 'draft' ? `<span class="level-pill">Draft</span>` : ''}</div>`
            : ''
        }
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
              ${s.level ? `<span class="level-pill">${esc(s.level)}</span>` : ''}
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
      <summary>Audio, Offline &amp; Data</summary>
      <div class="prefs-body">
        <div class="pref-row">
          <div>
            <strong>Your level</strong>
            <p class="muted small">Today’s scene prefers your comfort band</p>
          </div>
          <div class="seg three" role="group" aria-label="Your level">
            ${['N5', 'N4', 'N3']
              .map(
                lv => `
              <button type="button" data-act="setLevel" data-val="${lv}" aria-pressed="${(state.settings.level || 'N4') === lv}">${lv}</button>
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
              <div class="pref-row stack">
                <div>
                  <strong>Offline audio</strong>
                  <p class="muted small">Scenes you open save automatically. Without cached audio, offline Android falls back to Google TTS if Japanese voice data is downloaded.</p>
                </div>
                <div class="pref-actions">
                  ${
                    ui.offlineStatus === 'saved'
                      ? `<span class="pill cat-japan">Saved for offline ✓</span>`
                      : ui.offlineStatus === 'downloading'
                      ? `<span class="muted small">Saving audio for offline…</span>`
                      : `<button type="button" class="btn sm" data-act="saveOfflineAudio">Save all audio for offline${ui.offlineSizeMb ? ` (~${ui.offlineSizeMb} MB)` : ''}</button>`
                  }
                  <button type="button" class="btn ghost sm" data-act="speakText" data-text="めっちゃ自然な日本語、ペラペラになろう！">Test voice</button>
                </div>
                ${
                  ui.offlineStatus === 'downloading'
                    ? `<div class="offline-track" role="progressbar" aria-valuenow="${Math.round(ui.offlineProgress * 100)}" aria-valuemin="0" aria-valuemax="100"><div class="offline-fill" style="width:${Math.round(ui.offlineProgress * 100)}%"></div></div>`
                    : ''
                }
                ${
                  ui.storageEstimateMb !== null
                    ? `<div class="pref-meta"><span>Space used: ${ui.storageEstimateMb} MB</span></div>`
                    : ''
                }
              </div>
            `
            : ''
        }

        <div class="pref-row stack">
          <div>
            <strong>Your data</strong>
            <p class="muted small">Vault phrases and completed scenes live on this device. Export a JSON copy anytime, or merge a backup on a new phone.</p>
          </div>
          <div class="pref-actions">
            <button type="button" class="btn sm" data-act="exportBackup">Export backup</button>
            ${
              ui.canShareBackup
                ? `<button type="button" class="btn sm" data-act="shareBackup">Share…</button>`
                : ''
            }
            <button type="button" class="btn sm" data-act="triggerImportBackup">Import backup</button>
            <input type="file" id="import-backup-file" data-change="importBackup" accept="application/json,.json" hidden>
          </div>
          ${
            exportedLabel || ui.storagePersisted
              ? `<div class="pref-meta">${exportedLabel ? `<span>${esc(exportedLabel)}</span>` : ''}${ui.storagePersisted ? `<span>Storage: protected</span>` : ''}</div>`
              : ''
          }
        </div>

        ${
          ui.canInstall && !ui.isStandalone
            ? `
              <div class="pref-row">
                <div>
                  <strong>Install app</strong>
                  <p class="muted small">Add PeraPera to your home screen for offline train use</p>
                </div>
                <button type="button" class="btn primary sm" data-act="installApp">Install app</button>
              </div>
            `
            : ui.isIosSafari && !ui.isStandalone
            ? `<p class="muted small">Tip: Share → Add to Home Screen keeps your Vault safe and works offline.</p>`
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
