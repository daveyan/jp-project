// Japanese ruby markup parser & interactive breakdown token renderer.
// Markup format: {漢字|かんじ} for every kanji block.

const RUBY_TOKEN_RE = /\{([^|{}]+)\|([^|{}]+)\}|./gu;

export function esc(str) {
  return String(str ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

export function parseRuby(jp) {
  const atoms = [];
  let plain = '';
  const text = String(jp || '');
  for (const match of text.matchAll(RUBY_TOKEN_RE)) {
    const start = plain.length;
    if (match[1] !== undefined) {
      const base = match[1];
      const ruby = match[2];
      plain += base;
      atoms.push({ base, ruby, start, end: plain.length });
    } else {
      const ch = match[0];
      plain += ch;
      atoms.push({ base: ch, ruby: null, start, end: plain.length });
    }
  }
  return { atoms, plain };
}

export function toPlain(jp) {
  return String(jp || '').replace(/\{([^|{}]+)\|[^|{}]+\}/g, '$1');
}

function renderAtom(atom) {
  if (atom.ruby) {
    return `<ruby>${esc(atom.base)}<rt>${esc(atom.ruby)}</rt></ruby>`;
  }
  return esc(atom.base);
}

/**
 * Render Japanese text with ruby tags and clickable breakdown spans.
 * Each breakdown item whose `surface` appears in the plain text becomes a tappable button.
 */
export function renderJp(jp, { breakdown = [], prefix = '', activeKey = null } = {}) {
  const { atoms, plain } = parseRuby(jp);
  if (!breakdown.length) {
    return atoms.map(renderAtom).join('');
  }

  // Match longest surfaces first to avoid shorter tokens stealing part of longer expressions.
  const ordered = breakdown
    .map((item, idx) => ({ item, idx }))
    .filter(x => x.item && x.item.surface)
    .sort((a, b) => b.item.surface.length - a.item.surface.length);

  const atomOwner = new Array(atoms.length).fill(null);

  for (const { item, idx } of ordered) {
    let searchFrom = 0;
    while (searchFrom < plain.length) {
      const pos = plain.indexOf(item.surface, searchFrom);
      if (pos === -1) break;
      const endPos = pos + item.surface.length;

      // Find contiguous atoms covering [pos, endPos)
      const firstAtom = atoms.findIndex(a => a.end > pos);
      let lastAtom = firstAtom;
      while (lastAtom + 1 < atoms.length && atoms[lastAtom + 1].start < endPos) {
        lastAtom++;
      }

      if (firstAtom !== -1) {
        let free = true;
        for (let k = firstAtom; k <= lastAtom; k++) {
          if (atomOwner[k] !== null) {
            free = false;
            break;
          }
        }
        if (free) {
          const span = { idx, startAtom: firstAtom, endAtom: lastAtom };
          for (let k = firstAtom; k <= lastAtom; k++) {
            atomOwner[k] = span;
          }
          break; // Highlight first clean occurrence of each breakdown phrase
        }
      }
      searchFrom = pos + 1;
    }
  }

  let html = '';
  let i = 0;
  while (i < atoms.length) {
    const owner = atomOwner[i];
    if (!owner) {
      html += renderAtom(atoms[i]);
      i++;
      continue;
    }
    const key = `${prefix}:${owner.idx}`;
    const isActive = activeKey === key;
    let inner = '';
    for (let k = owner.startAtom; k <= owner.endAtom; k++) {
      inner += renderAtom(atoms[k]);
    }
    html += `<button type="button" class="tok${isActive ? ' is-active' : ''}" data-act="inspectToken" data-tok-key="${esc(key)}" aria-pressed="${isActive}">${inner}</button>`;
    i = owner.endAtom + 1;
  }

  return html;
}
