// Pitch accent (高低アクセント) visual diagrams for Breakdown Drawers and Vault cards.
// Tokyo standard dictionary-form pitch only; never graded or scored.

import { getVocabEntriesForText } from '../../data/index.js';
import { esc } from '../jp.js';
import { pitchPattern } from '../vocab.js';

export function renderPitchRow(entry, { surface = '' } = {}) {
  const primary = entry.accent[0];
  const alts = entry.accent.slice(1);
  const pat = pitchPattern(entry.reading, primary);
  const isDifferentForm = Boolean(surface && surface !== entry.word && surface !== entry.reading);

  const moraeHtml = pat.morae
    .map((m, i) => {
      const high = pat.levels[i] === 'H';
      const drop = i === pat.dropAfter;
      return `<span class="pitch-mora${high ? ' is-high' : ''}${drop ? ' is-drop' : ''}">${esc(m)}</span>`;
    })
    .join('');

  const ghostHtml = `<span class="pitch-ghost${pat.particleHigh ? ' is-high' : ' is-low'}" title="${
    pat.particleHigh ? 'Following particle stays high' : 'Following particle drops low'
  }">◦</span>`;

  const aria = `${entry.word} (${entry.reading}): ${pat.ariaDetail}${
    alts.length ? `; also ${alts.join(', ')}` : ''
  }`;

  return `
    <div class="pitch-row" role="group" aria-label="${esc(aria)}">
      <span class="pitch-word" lang="ja">${esc(entry.word)}</span>
      <span class="pitch-diagram" lang="ja" aria-hidden="true">${moraeHtml}${ghostHtml}</span>
      <span class="pitch-meta">
        <span class="pitch-badge">${esc(pat.label)}</span>
        ${alts.length ? `<span class="pitch-alt">also: ${esc(alts.join(', '))}</span>` : ''}
        ${isDifferentForm ? `<span class="pitch-dict-note">dictionary form</span>` : ''}
      </span>
    </div>
  `;
}

export function renderPitchSection(surface, { compact = false } = {}) {
  const entries = getVocabEntriesForText(surface);
  if (!entries.length) return '';

  return `
    <div class="pitch-section${compact ? ' is-compact' : ''}">
      ${
        compact
          ? ''
          : `<div class="pitch-head"><span class="pitch-title">Pitch · Tokyo standard</span></div>`
      }
      <div class="pitch-rows">
        ${entries.map(e => renderPitchRow(e, { surface })).join('')}
      </div>
    </div>
  `;
}
