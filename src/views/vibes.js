import { esc, renderJp, toPlain } from '../jp.js';
import { getState, isInVault } from '../state.js';
import { audioKeys } from '../audio.js';
import { isMicSupported, hasRecording } from '../mic.js';
import { catClass, renderPlayerTop, renderBreakdownDrawer, renderShadowBar } from './components.js';

const VIBES_SHADOW_DONE = '✓ Nice! Run it again if you want.';

export function renderVibes(scene, ui, nextScene) {
  const state = getState();
  const vs = ui.vibes;
  const furiOn = state.settings.furi;
  const micOk = isMicSupported();
  const allRevealed = scene.lines.every((_, idx) => vs.revealedJp.has(idx));

  const highlights = [];
  const seenSurf = new Set();
  for (const line of scene.lines) {
    for (const bd of line.breakdown || []) {
      if (!seenSurf.has(bd.surface)) {
        seenSurf.add(bd.surface);
        highlights.push(bd);
      }
      if (highlights.length >= 4) break;
    }
    if (highlights.length >= 4) break;
  }

  return `
    ${renderPlayerTop({ furiOn, rate: state.settings.rate })}

    ${
      ui.isPlayingRadio
        ? `
          <div class="radio-mini-bar">
            <span class="small">📻 Radio ${ui.radioPaused ? 'paused' : 'playing'}: <strong>${esc(ui.radioSceneTitle)}</strong> (${ui.radioLineNum}/${ui.radioLineTotal})</span>
            <div class="radio-actions">
              <button type="button" class="btn xs" data-act="toggleRadioPause">${ui.radioPaused ? '▶ Resume' : '⏸ Pause'}</button>
              <button type="button" class="btn danger xs" data-act="stopAudio">■ Stop</button>
            </div>
          </div>
        `
        : ''
    }

    <header class="scene-banner ${catClass(scene.category)}">
      <span class="pill ${catClass(scene.category)}">${esc(scene.vibeTag)} · Vibes → Decode</span>
      <h1>${esc(scene.title)}</h1>
      <p class="scene-context">${esc(scene.context)}</p>
      <div class="banner-actions">
        ${
          ui.isPlayingFull
            ? `<button type="button" class="btn danger sm" data-act="stopAudio">■ Stop Listening</button>`
            : `<button type="button" class="btn primary sm" data-act="playFullVibes">▶ Listen by Vibes (Full Scene)</button>`
        }
        <button type="button" class="chip sm${ui.vibesLoop ? ' is-on' : ''}" data-act="toggleVibesLoop" aria-pressed="${ui.vibesLoop}">
          🔁 Loop${ui.vibesLoop ? ' On' : ''}
        </button>
        <button type="button" class="btn sm" data-act="vibesToggleAll">
          ${allRevealed ? 'Hide Japanese (Re-test ear)' : 'Reveal all lines'}
        </button>
      </div>
    </header>

    <div class="vibes-lines ${furiOn ? '' : 'furi-off'}">
      ${scene.lines
        .map((line, idx) => {
          const jpShown = vs.revealedJp.has(idx);
          const enShown = vs.revealedEn.has(idx);
          const isPlayingThis =
            ui.playingLineIdx === idx ||
            (ui.isPlayingRadio && ui.radioSceneId === scene.id && ui.radioLineNum === idx + 1);
          const shadowKey = `v:${idx}`;
          const showShadowBar = ui.shadow && ui.shadow.targetKey === shadowKey;
          const isShadowActive = showShadowBar && ui.shadow.phase !== 'done';
          const prefix = `v:${idx}`;
          const micKey = shadowKey;
          const isRecThis = ui.micRecordingKey === micKey;
          const hasRec = micOk && hasRecording(micKey);
          const isPlayRec = ui.micPlayingKey === micKey;

          let activeItem = null;
          if (ui.activeTokenKey && ui.activeTokenKey.startsWith(prefix + ':')) {
            const tokIdx = Number(ui.activeTokenKey.slice(prefix.length + 1));
            activeItem = line.breakdown?.[tokIdx] || null;
          }

          return `
            <article class="line-card${isPlayingThis ? ' is-playing' : ''}${jpShown ? ' is-revealed' : ''}">
              <div class="line-meta">
                <span class="speaker-tag">${esc(line.speaker)}</span>
                <span class="muted tiny">${idx + 1} / ${scene.lines.length}</span>
                <div class="line-tools">
                  <button type="button" class="icon-btn" data-act="playVibesLine" data-idx="${idx}" aria-label="Play line ${idx + 1}">🔊</button>
                  <button type="button" class="btn xs${isShadowActive ? ' primary' : ''}" data-act="shadowVibesLine" data-idx="${idx}">
                    ${isShadowActive ? '■ Stop' : '🎙 Shadow'}
                  </button>
                  ${
                    micOk
                      ? `<button type="button" class="btn xs mic-rec${isRecThis ? ' is-recording' : ''}" data-act="toggleMicVibes" data-idx="${idx}" aria-label="${
                          isRecThis ? 'Stop recording' : `Record line ${idx + 1}`
                        }">${isRecThis ? '■ Stop' : '● Rec'}</button>`
                      : ''
                  }
                </div>
              </div>

              ${
                jpShown
                  ? `
                    <p class="jp-line" lang="ja">
                      ${renderJp(line.jp, { breakdown: line.breakdown, prefix, activeKey: ui.activeTokenKey })}
                    </p>
                    <p class="tap-hint muted tiny">Tap any underlined phrase for nuance</p>
                  `
                  : `
                    <div class="vibe-veil">
                      <button type="button" class="btn sm" data-act="playVibesLine" data-idx="${idx}">🎧 Listen first</button>
                      <button type="button" class="btn ghost sm" data-act="revealVibesJp" data-idx="${idx}">Reveal Japanese</button>
                    </div>
                  `
              }

              ${
                hasRec
                  ? `
                    <div class="mic-playback-row">
                      <button type="button" class="btn xs${isPlayRec ? ' primary' : ''}" data-act="playMic" data-mic-key="${esc(micKey)}">
                        ${isPlayRec ? '■ Playing Me' : '▶ Play Me'}
                      </button>
                      <button type="button" class="btn xs${ui.isComparingMic && ui.playingLineIdx === idx ? ' primary' : ''}" data-act="compareMicVibes" data-idx="${idx}">
                        ⇄ Compare (Native → Me)
                      </button>
                    </div>
                  `
                  : ''
              }

              ${showShadowBar ? renderShadowBar(ui.shadow, VIBES_SHADOW_DONE) : ''}

              ${renderBreakdownDrawer(activeItem, scene)}

              ${
                jpShown
                  ? enShown
                    ? `<p class="en-line">${esc(line.en)}</p>`
                    : `<button type="button" class="link-btn tiny" data-act="revealVibesEn" data-idx="${idx}">Show English</button>`
                  : ''
              }
            </article>
          `;
        })
        .join('')}
    </div>

    ${
      vs.finished
        ? `
          <section class="win-card">
            <div class="win-badge">2-Min Win ✓</div>
            <h2>You just decoded "${esc(scene.title)}"</h2>
            <p class="muted">Re-listen once straight through now that your ear knows every boundary—that’s where real comprehension clicks.</p>
            <div class="win-picks">
              <p class="tiny muted">Quick-save standout expressions to your Vault:</p>
              <div class="quick-save-row">
                ${highlights
                  .map(h => {
                    const saved = isInVault(h.surface, h.reading);
                    return `
                      <button type="button" class="chip sm${saved ? ' is-saved' : ''}" data-act="toggleVaultToken"
                        data-surface="${esc(h.surface)}"
                        data-reading="${esc(h.reading || '')}"
                        data-meaning="${esc(h.meaning)}"
                        data-nuance="${esc(h.nuance)}"
                        data-scene-id="${esc(scene.id)}"
                        data-scene-title="${esc(scene.title)}">
                        ${saved ? '★' : '☆'} <span lang="ja">${esc(h.surface)}</span>
                      </button>
                    `;
                  })
                  .join('')}
              </div>
            </div>
            <div class="hero-actions">
              <button type="button" class="btn sm" data-act="playFullVibes">▶ Re-listen Full Scene</button>
              ${
                nextScene
                  ? `<button type="button" class="btn primary sm" data-act="openScene" data-id="${esc(nextScene.id)}">Next: ${esc(nextScene.title)} →</button>`
                  : ''
              }
              <button type="button" class="btn ghost sm" data-act="nav" data-view="home">Done for now</button>
            </div>
          </section>
        `
        : `
          <div class="scene-finish-bar">
            <button type="button" class="btn primary lg" data-act="finishVibes">Mark Scene Complete ✓</button>
          </div>
        `
    }

    <p class="shortcut-hint muted tiny">Shortcuts: Space listen · S shadow · L loop · F furigana · Esc stop</p>
  `;
}

export function getVibesAudioItems(scene) {
  return scene.lines.map((l, idx) => ({
    text: toPlain(l.jp),
    audioKey: audioKeys.lineKey(scene.id, idx)
  }));
}
