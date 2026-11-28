// Core 1000 pitch accent utilities & shared mora counter (mirrors tools/common.py).

const SMALL_MORA_KANA = new Set('ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ');

export const MORA_TEST_TABLE = [
  ['きょう', 2],
  ['がっこう', 4],
  ['ラーメン', 4],
  ['しゅっぱつ', 4],
  ['ヴァイオリン', 5]
];

export function splitMorae(reading) {
  const morae = [];
  for (const ch of String(reading || '')) {
    if (SMALL_MORA_KANA.has(ch) && morae.length) {
      morae[morae.length - 1] += ch;
    } else {
      morae.push(ch);
    }
  }
  return morae;
}

export function countMorae(reading) {
  return splitMorae(reading).length;
}

/**
 * Compute Tokyo-standard pitch pattern for a reading and accent type n (0..M).
 * - 0 (平板 heiban): L H...H, particle H
 * - 1 (頭高 atamadaka): H L...L, particle L
 * - 1 < n < M (中高 nakadaka): L H...H (up to n), then L..., particle L
 * - n = M (尾高 odaka, M >= 2): L H...H, particle L
 */
export function pitchPattern(reading, accentType) {
  const morae = splitMorae(reading);
  const M = morae.length;
  const n = Number(accentType) || 0;
  const levels = [];

  for (let i = 0; i < M; i++) {
    if (n === 0) {
      levels.push(i === 0 ? 'L' : 'H');
    } else if (n === 1) {
      levels.push(i === 0 ? 'H' : 'L');
    } else {
      levels.push(i > 0 && i < n ? 'H' : 'L');
    }
  }

  let kind = 'heiban';
  let kindJp = '平板';
  let kindEn = 'heiban';
  let dropAfter = -1;
  let particleHigh = true;

  if (n === 0) {
    kind = 'heiban';
    kindJp = '平板';
    kindEn = 'heiban';
    dropAfter = -1;
    particleHigh = true;
  } else if (n === 1) {
    kind = 'atamadaka';
    kindJp = '頭高';
    kindEn = 'atamadaka';
    dropAfter = 0;
    particleHigh = false;
  } else if (n >= M) {
    kind = 'odaka';
    kindJp = '尾高';
    kindEn = 'odaka';
    dropAfter = M - 1;
    particleHigh = false;
  } else {
    kind = 'nakadaka';
    kindJp = '中高';
    kindEn = 'nakadaka';
    dropAfter = n - 1;
    particleHigh = false;
  }

  const spokenSteps = morae.map((m, i) => `${m} ${levels[i] === 'H' ? 'high' : 'low'}`).join(', ');
  const particleDesc = `particle ${particleHigh ? 'high' : 'low'}`;

  return {
    morae,
    levels,
    dropAfter,
    particleHigh,
    accentType: n,
    kind,
    kindJp,
    kindEn,
    label: `${kindJp} ${kindEn} · ${n}`,
    ariaDetail: `${spokenSteps}, ${particleDesc}; ${kindEn} ${n}`
  };
}
