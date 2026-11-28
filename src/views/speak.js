import { esc, renderJp, toPlain } from '../jp.js';
import { getState, isInVault } from '../state.js';
import { isMicSupported, hasRecording } from '../mic.js';
import { catClass, renderPlayerTop, renderBreakdownDrawer, renderShadowBar } from './components.js';

const SPEAK_SHADOW_DONE = '✓ Smooth! Ready for the next turn.';

export function renderSpeak(scene, ui, nextScene) {
  const state = getState();
  const ss = ui.speak;
  const furiOn = state.settings.furi;

  if (ss.finished) {
    const chosenReplies = scene.turns
      .map((turn, idx) => {
        const chosenId = ss.chosenByTurn[idx];
        return turn.replies.find(r => r.id === chosenId) || turn.replies[0];
      })
      .filter(Boolean);

    return `
      <div class="player-top">
        <button type="button" class="btn ghost sm" data-act="backFromScene">← Back</button>
      </div>

      <section class="win-card">
        <div class="win-badge">Conversation Complete ✓</div>
        <h2>You handled "${esc(scene.title)}"</h2>
        <p class="muted">Here are the replies you practiced—replay any line out loud or save it to your Vault for your next trip.</p>
        <div class="recap-list ${furiOn ? '' : 'furi-off'}">
          ${chosenReplies
            .map(rep => {
              const plain = toPlain(rep.jp);
              const saved = isInVault(plain, '');
              return `
                <div class="recap-row">
                  <div>
                    <p class="jp-line sm" lang="ja">${renderJp(rep.jp)}</p>
                    <p class="muted small">${esc(rep.en)}</p>
                  </div>
                  <div class="recap-actions">
                    <button type="button" class="icon-btn" data-act="speakText" data-text="${esc(plain)}" aria-label="Play reply">🔊</button>
                    <button type="button" class="btn xs${saved ? ' saved' : ''}" data-act="toggleVaultToken"
                      data-surface="${esc(plain)}"
                      data-reading=""
                      data-meaning="${esc(rep.en)}"
                      data-nuance="${esc(rep.nuance)}"
                      data-scene-id="${esc(scene.id)}"
                      data-scene-title="${esc(scene.title)}">
                      ${saved ? '★' : '☆'}
                    </button>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
        <div class="hero-actions">
          <button type="button" class="btn sm" data-act="restartSpeak">Run it again</button>
          ${
            nextScene
              ? `<button type="button" class="btn primary sm" data-act="openScene" data-id="${esc(nextScene.id)}">Next: ${esc(nextScene.title)} →</button>`
              : ''
          }
          <button type="button" class="btn ghost sm" data-act="nav" data-view="home">Done for now</button>
        </div>
      </section>
    `;
  }

  const turnIdx = ss.turnIdx;
  const turn = scene.turns[turnIdx];
  const chosenId = ss.chosenByTurn[turnIdx] || turn.replies[0].id;
  const chosenReply = turn.replies.find(r => r.id === chosenId) || turn.replies[0];

  const promptPrefix = `sp:${turnIdx}`;
  let activePromptItem = null;
  if (ui.activeTokenKey && ui.activeTokenKey.startsWith(promptPrefix + ':')) {
    const idx = Number(ui.activeTokenKey.slice(promptPrefix.length + 1));
    activePromptItem = turn.promptBreakdown?.[idx] || null;
  }

  const shadowKey = `sr:${turnIdx}:${chosenReply.id}`;
  const showShadowBar = ui.shadow && ui.shadow.targetKey === shadowKey;
  const isShadowActive = showShadowBar && ui.shadow.phase !== 'done';
  const chosenPlain = toPlain(chosenReply.jp);
  const chosenSaved = isInVault(chosenPlain, '');
  const micOk = isMicSupported();
  const micKey = shadowKey;
  const isRecThis = ui.micRecordingKey === micKey;
  const hasRec = micOk && hasRecording(micKey);
  const isPlayRec = ui.micPlayingKey === micKey;

  return `
    ${renderPlayerTop({ furiOn, rate: state.settings.rate })}

    <header class="scene-banner ${catClass(scene.category)}">
      <div class="banner-top-row">
        <span class="pill ${catClass(scene.category)}">${esc(scene.vibeTag)} · Speak in Japan</span>
        <span class="muted small">Turn ${turnIdx + 1} of ${scene.turns.length}</span>
      </div>
      <h1>${esc(scene.title)}</h1>
      <p class="scene-context">${esc(scene.context)}</p>
      <div class="turn-dots" aria-hidden="true">
        ${scene.turns
          .map((_, i) => `<span class="turn-dot${i === turnIdx ? ' is-now' : i < turnIdx ? ' is-done' : ''}"></span>`)
          .join('')}
      </div>
    </header>

    <div class="speak-stage ${furiOn ? '' : 'furi-off'}">
      <section class="prompt-card">
        <div class="line-meta">
          <span class="speaker-tag">${esc(turn.speaker)} says</span>
          <button type="button" class="btn sm" data-act="playSpeakPrompt">🔊 Listen</button>
        </div>

        <p class="jp-line" lang="ja">
          ${renderJp(turn.promptJp, {
            breakdown: turn.promptBreakdown || [],
            prefix: promptPrefix,
            activeKey: ui.activeTokenKey
          })}
        </p>

        ${renderBreakdownDrawer(activePromptItem, scene)}

        ${
          ss.showPromptEn
            ? `<p class="en-line">${esc(turn.promptEn)}</p>`
            : `<button type="button" class="link-btn tiny" data-act="togglePromptEn">Show English</button>`
        }
      </section>

      <section class="replies-section">
        <h2 class="subhead">How would you reply?</h2>
        <div class="reply-grid" role="radiogroup" aria-label="Choose your reply">
          ${turn.replies
            .map(rep => {
              const selected = rep.id === chosenReply.id;
              const repPrefix = `sr:${turnIdx}:${rep.id}`;
              let activeRepItem = null;
              if (ui.activeTokenKey && ui.activeTokenKey.startsWith(repPrefix + ':')) {
                const idx = Number(ui.activeTokenKey.slice(repPrefix.length + 1));
                activeRepItem = rep.breakdown?.[idx] || null;
              }
              return `
                <div class="reply-card${selected ? ' is-selected' : ''}" data-reply-card>
                  <div class="reply-head">
                    <button type="button" class="reply-radio" role="radio" aria-checked="${selected}" data-act="pickReply" data-reply-id="${esc(rep.id)}">
                      <span class="radio-dot" aria-hidden="true"></span>
                      <strong>${esc(rep.style)}</strong>
                    </button>
                    <span class="tone-pill">${esc(rep.tone)}</span>
                  </div>
                  <p class="jp-line" lang="ja">
                    ${renderJp(rep.jp, {
                      breakdown: rep.breakdown || [],
                      prefix: repPrefix,
                      activeKey: ui.activeTokenKey
                    })}
                  </p>
                  <p class="en-line sm">${esc(rep.en)}</p>
                  <p class="reply-nuance">${esc(rep.nuance)}</p>
                  ${renderBreakdownDrawer(activeRepItem, scene)}
                </div>
              `;
            })
            .join('')}
        </div>
      </section>

      <section class="practice-dock">
        <div class="practice-head">
          <span class="eyebrow">Say your pick out loud</span>
          <span class="muted tiny">Listen once, then repeat in the pause</span>
        </div>

        ${showShadowBar ? renderShadowBar(ui.shadow, SPEAK_SHADOW_DONE) : ''}

        <div class="practice-actions">
          <button type="button" class="btn primary" data-act="shadowSpeakReply">
            ${isShadowActive ? '■ Stop Shadowing' : '🎙 Shadow This Reply'}
          </button>
          <button type="button" class="btn" data-act="playSpeakReply">🔊 Play Only</button>
          ${
            micOk
              ? `<button type="button" class="btn mic-rec${isRecThis ? ' is-recording' : ''}" data-act="toggleMicSpeak">${
                  isRecThis ? '■ Stop Rec' : '● Record Me'
                }</button>`
              : ''
          }
          ${
            hasRec
              ? `
                <button type="button" class="btn${isPlayRec ? ' primary' : ''}" data-act="playMic" data-mic-key="${esc(micKey)}">
                  ${isPlayRec ? '■ Playing Me' : '▶ Play Me'}
                </button>
                <button type="button" class="btn${ui.isComparingMic ? ' primary' : ''}" data-act="compareMicSpeak">
                  ⇄ Compare
                </button>
              `
              : ''
          }
          <button type="button" class="btn ghost${chosenSaved ? ' saved' : ''}" data-act="toggleVaultToken"
            data-surface="${esc(chosenPlain)}"
            data-reading=""
            data-meaning="${esc(chosenReply.en)}"
            data-nuance="${esc(chosenReply.nuance)}"
            data-scene-id="${esc(scene.id)}"
            data-scene-title="${esc(scene.title)}">
            ${chosenSaved ? '★ Saved' : '☆ Save line'}
          </button>
        </div>

        <div class="turn-nav">
          ${
            turnIdx > 0
              ? `<button type="button" class="btn ghost sm" data-act="speakPrev">← Previous</button>`
              : '<span></span>'
          }
          <button type="button" class="btn primary sm" data-act="speakNext">
            ${turnIdx < scene.turns.length - 1 ? 'Next Turn →' : 'Finish Conversation ✓'}
          </button>
        </div>
      </section>
      <p class="shortcut-hint muted tiny">Shortcuts: Space play · S shadow · ←/→ turns · F furigana · Esc stop</p>
    </div>
  `;
}
