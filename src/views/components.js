// Shared view helpers so Vibes, Speak, Home, and Scenes never drift.

import { getPatternById } from '../../data/index.js';
import { esc } from '../jp.js';
import { isInVault } from '../state.js';
import { renderPitchSection } from './pitch-view.js';

export function catClass(cat) {
  if (cat === 'core') return 'cat-core';
  if (cat === 'watches') return 'cat-watches';
  return 'cat-japan';
}

export function renderPlayerTop({ furiOn, rate }) {
  return `
    <div class="player-top">
      <button type="button" class="btn ghost sm" data-act="backFromScene">← Back</button>
      <div class="player-controls">
        <button type="button" class="chip sm${furiOn ? ' is-on' : ''}" data-act="toggleFuri" title="Toggle furigana (F)">
          <span lang="ja">あ</span> Furigana
        </button>
        <div class="seg compact" role="group" aria-label="Playback speed">
          ${[0.85, 1.0, 1.15]
            .map(
              r => `
            <button type="button" data-act="setRate" data-val="${r}" aria-pressed="${Math.abs(rate - r) < 0.03}">${r}x</button>
          `
            )
            .join('')}
        </div>
      </div>
    </div>
  `;
}

function renderPatternLink(patternId) {
  if (!patternId) return '';
  const pat = getPatternById(patternId);
  if (!pat) return '';
  const base = pat.base ? getPatternById(pat.base) : null;
  const parts = [pat.label];
  if (base) {
    parts.push(`${pat.register} ${base.label}`);
  }
  parts.push(pat.level);
  return `<p class="bd-pattern" lang="ja">${parts.map(esc).join(' · ')}</p>`;
}

export function renderBreakdownDrawer(item, scene) {
  if (!item) return '';
  const saved = isInVault(item.surface, item.reading);
  return `
    <div class="breakdown-drawer" role="region" aria-label="Phrase breakdown">
      <div class="bd-head">
        <div>
          <span class="bd-surface" lang="ja">${esc(item.surface)}</span>
          ${
            item.reading && item.reading !== item.surface
              ? `<span class="bd-reading" lang="ja">${esc(item.reading)}</span>`
              : ''
          }
        </div>
        <div class="bd-actions">
          <button type="button" class="icon-btn" data-act="speakText" data-text="${esc(item.surface)}" aria-label="Play phrase">🔊</button>
          <button type="button" class="btn sm ${saved ? 'saved' : ''}" data-act="toggleVaultToken"
            data-surface="${esc(item.surface)}"
            data-reading="${esc(item.reading || '')}"
            data-meaning="${esc(item.meaning)}"
            data-nuance="${esc(item.nuance)}"
            data-scene-id="${esc(scene.id)}"
            data-scene-title="${esc(scene.title)}">
            ${saved ? '★ Saved' : '☆ Save'}
          </button>
          <button type="button" class="icon-btn" data-act="closeBreakdown" aria-label="Close breakdown">✕</button>
        </div>
      </div>
      <p class="bd-meaning">${esc(item.meaning)}</p>
      <p class="bd-nuance">${esc(item.nuance)}</p>
      ${renderPitchSection(item.surface)}
      ${renderPatternLink(item.pattern)}
    </div>
  `;
}

export function shadowLabel(shadow, doneText = '✓ Nice! Run it again if you want.') {
  if (!shadow || shadow.phase === 'listen') return '🎧 Listen closely…';
  if (shadow.phase === 'speak') return `🎙 Your turn — say it out loud! (${shadow.remaining}s)`;
  return doneText;
}

export function renderShadowBar(shadow, doneText = '✓ Nice! Run it again if you want.') {
  if (!shadow) return '';
  return `
    <div class="shadow-bar" data-shadow-bar data-done-text="${esc(doneText)}">
      <div class="shadow-status">
        <span data-shadow-label>${esc(shadowLabel(shadow, doneText))}</span>
      </div>
      <div class="shadow-track">
        <div class="shadow-fill" data-shadow-fill style="width:${Math.round((shadow.progress || 0) * 100)}%"></div>
      </div>
    </div>
  `;
}
