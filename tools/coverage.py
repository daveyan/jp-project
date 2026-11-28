#!/usr/bin/env python3
"""Curriculum spine coverage report & gap-filling scene brief generator.

Usage:
  python3 tools/coverage.py                   # coverage report (live scenes)
  python3 tools/coverage.py --include-drafts  # include draft scenes in counts
  python3 tools/coverage.py --suggest 3       # 3 paste-ready briefs for new scenes
  .venv/bin/python tools/coverage.py --vocab  # optional vocabulary commonness check
"""

import argparse
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import strip_ruby  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
LEVEL_ORDER = {'N5': 1, 'N4': 2, 'N3': 3, 'N2': 4}
CATS = ['japan', 'watches', 'core']
MODES = ['vibes', 'speak']


def load_all() -> tuple[list[dict], list[dict]]:
    patterns = json.loads((ROOT / 'data' / 'patterns.json').read_text(encoding='utf-8'))
    vibes = json.loads((ROOT / 'data' / 'vibes-scenes.json').read_text(encoding='utf-8'))
    speak = json.loads((ROOT / 'data' / 'speak-scenes.json').read_text(encoding='utf-8'))
    return patterns, vibes + speak


def scene_plain_texts(scene: dict) -> list[str]:
    texts = []
    if scene['mode'] == 'vibes':
        for line in scene['lines']:
            texts.append(strip_ruby(line['jp']))
    else:
        for turn in scene['turns']:
            texts.append(strip_ruby(turn['promptJp']))
            for rep in turn['replies']:
                texts.append(strip_ruby(rep['jp']))
    return texts


def scene_breakdown_surfaces(scene: dict) -> set[str]:
    surfaces = set()
    if scene['mode'] == 'vibes':
        for line in scene['lines']:
            for b in line.get('breakdown', []):
                surfaces.add(b['surface'])
    else:
        for turn in scene['turns']:
            for b in turn.get('promptBreakdown', []):
                surfaces.add(b['surface'])
            for rep in turn['replies']:
                for b in rep.get('breakdown', []):
                    surfaces.add(b['surface'])
    return surfaces


def load_vocab_data() -> tuple[list[dict], dict[str, list[str]]]:
    vpath = ROOT / 'data' / 'vocab.json'
    lpath = ROOT / 'data' / 'vocab-links.json'
    if not vpath.exists() or not lpath.exists():
        return [], {}
    return json.loads(vpath.read_text(encoding='utf-8')), json.loads(lpath.read_text(encoding='utf-8'))


def compute_core_vocab_stats(scenes: list[dict], vocab: list[dict], links: dict[str, list[str]]) -> tuple[dict[str, set[str]], dict[str, set[str]]]:
    taught_in: dict[str, set[str]] = defaultdict(set)
    met_in: dict[str, set[str]] = defaultdict(set)
    for s in scenes:
        sid = s['id']
        for sf in scene_breakdown_surfaces(s):
            for vid in links.get(sf, []):
                taught_in[vid].add(sid)
        for txt in scene_plain_texts(s):
            for vid in links.get(txt, []):
                met_in[vid].add(sid)
    return taught_in, met_in


def print_core_vocab_report(scenes: list[dict], include_drafts: bool) -> None:
    vocab, links = load_vocab_data()
    if not vocab:
        return
    pool = scenes if include_drafts else [s for s in scenes if s.get('status') == 'live']
    taught_in, met_in = compute_core_vocab_stats(pool, vocab, links)
    by_rank = sorted(vocab, key=lambda e: e['rank'])

    untaught = [e for e in by_rank if not taught_in[e['id']]]
    line_only = [e for e in by_rank if not taught_in[e['id']] and met_in[e['id']]]
    never_met = [e for e in by_rank if not taught_in[e['id']] and not met_in[e['id']]]
    taught = [e for e in by_rank if taught_in[e['id']]]

    print('\n4. CORE 1000 VOCAB COVERAGE:')
    print(f'   Taught in breakdowns: {len(taught)} / {len(vocab)}')
    print(f'   Met in lines only:    {len(line_only)}')
    print(f'   Not yet met:          {len(never_met)}')
    if untaught:
        top_next = ', '.join(f'{e["word"]} (#{e["rank"]})' for e in untaught[:15])
        print(f'   Top untaught by rank: {top_next}')


def print_report(patterns: list[dict], scenes: list[dict], include_drafts: bool) -> None:
    pool = scenes if include_drafts else [s for s in scenes if s.get('status') == 'live']
    drafts = [s for s in scenes if s.get('status') == 'draft']

    pat_scenes: dict[str, list[str]] = defaultdict(list)
    for s in pool:
        for pid in s.get('patterns', []):
            pat_scenes[pid].append(s['id'])

    label = 'live + draft' if include_drafts else 'live'
    print(f'=== Curriculum Coverage Report ({len(pool)} {label} scenes; {len(drafts)} draft) ===\n')

    # 1. Gaps
    zero = [p for p in patterns if len(pat_scenes[p['id']]) == 0]
    one = [p for p in patterns if len(pat_scenes[p['id']]) == 1]

    def sort_key(p):
        return (p.get('priority', 3), 0 if p.get('star') else 1, LEVEL_ORDER.get(p['level'], 9), p['id'])

    zero.sort(key=sort_key)
    one.sort(key=sort_key)

    print(f'1. GAPS — 0 scenes ({len(zero)} patterns):')
    for p in zero:
        star = '★' if p.get('star') else ' '
        base = f' (base: {p["base"]})' if p.get('base') else ''
        print(f'   P{p["priority"]} {star} {p["level"]}  {p["id"]:<20} {p["label"]}{base}')

    print(f'\n   Thin — 1 scene only ({len(one)} patterns):')
    for p in one:
        star = '★' if p.get('star') else ' '
        print(f'   P{p["priority"]} {star} {p["level"]}  {p["id"]:<20} ({pat_scenes[p["id"]][0]})')

    # 2. Spread
    print('\n2. SPREAD (by level × category × mode):')
    by_level = Counter(s['level'] for s in pool)
    by_cat = Counter(s['category'] for s in pool)
    by_mode = Counter(s['mode'] for s in pool)
    print('   Levels:    ', ', '.join(f'{lv}: {by_level[lv]}' for lv in ('N5', 'N4', 'N3', 'N2') if by_level[lv]))
    print('   Categories:', ', '.join(f'{c}: {by_cat[c]}' for c in CATS))
    print('   Modes:     ', ', '.join(f'{m}: {by_mode[m]}' for m in MODES))

    # 3. Untagged hints
    print('\n3. UNTAGGED HINTS (heuristic warnings only):')
    hints = 0
    for s in pool:
        tagged = set(s.get('patterns', []))
        joined = '\n'.join(scene_plain_texts(s))
        found = []
        for p in patterns:
            if p['id'] in tagged:
                continue
            if LEVEL_ORDER[p['level']] > LEVEL_ORDER[s['level']]:
                continue
            if any(m in joined for m in p.get('match', [])):
                found.append(p['id'])
        if found:
            hints += 1
            print(f'   {s["id"]}: {", ".join(found[:8])}{" ..." if len(found) > 8 else ""}')
    if hints == 0:
        print('   (none)')

    print_core_vocab_report(scenes, include_drafts)


def suggest_briefs(patterns: list[dict], scenes: list[dict], count: int, include_drafts: bool) -> None:
    pool = scenes if include_drafts else [s for s in scenes if s.get('status') == 'live']
    pat_counts = Counter()
    existing_bundles = set()
    cat_counts = Counter()
    mode_counts = Counter()

    for s in pool:
        pats = s.get('patterns', [])
        for pid in pats:
            pat_counts[pid] += 1
        existing_bundles.add(frozenset(pats))
        cat_counts[s['category']] += 1
        mode_counts[s['mode']] += 1

    # Buckets per spec recipe: 1 ★ N5 review + 2 N4 target + 1 casual-layer (max 1 N3 stretch)
    n5_star = [p for p in patterns if p['level'] == 'N5' and p.get('star')]
    n5_other = [p for p in patterns if p['level'] == 'N5' and not p.get('star') and p['kind'] != 'contraction']
    n4_grammar = [p for p in patterns if p['level'] == 'N4' and p['kind'] == 'grammar' and not p.get('base')]
    casual_layer = [
        p for p in patterns
        if p.get('base') or p['kind'] in ('contraction', 'sentence-ending', 'filler', 'reaction')
    ]

    def pick_least(bucket: list[dict], used: set[str], max_level: str = 'N4') -> dict | None:
        cands = [
            p for p in bucket
            if p['id'] not in used and LEVEL_ORDER[p['level']] <= LEVEL_ORDER[max_level]
        ]
        if not cands:
            return None
        cands.sort(key=lambda p: (pat_counts[p['id']], p.get('priority', 3), p['id']))
        return cands[0]

    vocab, links = load_vocab_data()
    taught_in, _met_in = compute_core_vocab_stats(pool, vocab, links) if vocab else ({}, {})
    untaught_vocab = [e for e in sorted(vocab, key=lambda x: x['rank']) if not taught_in.get(e['id'])]
    vocab_cursor = 0

    print(f'=== Suggested Scene Briefs ({count}) ===\n')
    for i in range(count):
        # Rotate toward least-covered category and mode
        cat = min(CATS, key=lambda c: (cat_counts[c], CATS.index(c)))
        mode = min(MODES, key=lambda m: (mode_counts[m], MODES.index(m)))

        used: set[str] = set()
        picked: list[dict] = []

        # 1 ★ N5 review (fall back to uncovered N5 if all ★ are well-covered)
        p_n5 = pick_least(n5_star, used, 'N5')
        if p_n5 and pat_counts[p_n5['id']] >= 2:
            alt_n5 = pick_least(n5_other, used, 'N5')
            if alt_n5 and pat_counts[alt_n5['id']] == 0:
                p_n5 = alt_n5
        if p_n5:
            used.add(p_n5['id'])
            picked.append(p_n5)

        # 2 N4 target patterns
        for _ in range(2):
            p_n4 = pick_least(n4_grammar, used, 'N4')
            if p_n4:
                used.add(p_n4['id'])
                picked.append(p_n4)

        # 1 casual-layer pattern (allow N3 stretch occasionally if all N4 casuals covered)
        p_cas = pick_least(casual_layer, used, 'N4')
        if not p_cas or pat_counts[p_cas['id']] >= 1:
            n3_cas = pick_least([p for p in casual_layer if p['level'] == 'N3'], used, 'N3')
            if n3_cas and pat_counts[n3_cas['id']] == 0:
                p_cas = n3_cas
        if p_cas:
            used.add(p_cas['id'])
            picked.append(p_cas)

        scene_level = max((p['level'] for p in picked), key=lambda lv: LEVEL_ORDER[lv])

        # Bump simulated counts so each suggested bundle is distinct
        for p in picked:
            pat_counts[p['id']] += 1
        cat_counts[cat] += 1
        mode_counts[mode] += 1

        pat_desc = ', '.join(
            f"{p['id']}{'★' if p.get('star') else ''} ({'casual' if p.get('base') or p['kind'] != 'grammar' else p['level']})"
            for p in picked
        )
        print(f'--- Brief #{i + 1} ---')
        print(f'Mode: {mode} · Category: {cat} · Level: {scene_level}')
        print(f'Patterns: {pat_desc}')
        if untaught_vocab:
            chunk = untaught_vocab[vocab_cursor : vocab_cursor + 4]
            vocab_cursor += len(chunk)
            if chunk:
                vdesc = ', '.join(f"{e['id']} ({e['word']}, #{e['rank']})" for e in chunk)
                print(f'Vocab: {vdesc}')
        print('Topic: <pick a natural Japan Trip / Watch / Core 1000 scenario>')
        print()


def run_vocab_report(scenes: list[dict]) -> int:
    try:
        import math
        import fugashi
        from wordfreq import get_frequency_dict
    except ImportError:
        print(
            'Optional vocab check requires fugashi, unidic-lite, and wordfreq in .venv:\n'
            '  .venv/bin/pip install fugashi unidic-lite wordfreq',
            file=sys.stderr,
        )
        return 1

    freq_dict = get_frequency_dict('ja')

    def zipf(word: str) -> float:
        f = freq_dict.get(word, 0.0)
        return math.log10(f * 1e9) if f > 0 else 0.0

    allow_path = ROOT / 'tools' / 'vocab_allow.txt'
    allow = set()
    if allow_path.exists():
        for line in allow_path.read_text(encoding='utf-8').splitlines():
            w = line.strip()
            if w and not w.startswith('#'):
                allow.add(w)

    tagger = fugashi.Tagger()
    print('=== Vocabulary Commonness Report (Zipf >= 4.0) ===\n')
    for s in scenes:
        surfaces = scene_breakdown_surfaces(s)
        total = 0
        common = 0
        rare = []
        for text in scene_plain_texts(s):
            for tok in tagger(text):
                pos1 = tok.feature.pos1 or ''
                pos2 = tok.feature.pos2 or ''
                if pos1 in ('助詞', '助動詞', '補助記号', '記号', '空白') or pos2 in ('固有名詞', '数詞'):
                    continue
                lemma = (tok.feature.lemma or tok.surface).split('-')[0]
                if lemma in allow or tok.surface in allow or any(tok.surface in sf for sf in surfaces):
                    continue
                total += 1
                if max(zipf(lemma), zipf(tok.surface)) >= 4.0:
                    common += 1
                else:
                    rare.append(lemma)
        pct = (common / total * 100) if total else 100.0
        flag = '  <-- CHECK' if pct < 90.0 else ''
        rare_str = ', '.join(sorted(set(rare))[:8])
        print(f'  {s["id"]:<32} {pct:5.1f}% common ({common}/{total}){flag}')
        if rare_str:
            print(f'      rare: {rare_str}')
    return 0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--suggest', type=int, default=0, help='Print N paste-ready briefs for new scenes')
    parser.add_argument('--include-drafts', action='store_true', help='Include draft scenes in coverage counts')
    parser.add_argument('--vocab', action='store_true', help='Run optional fugashi + wordfreq vocabulary check')
    args = parser.parse_args()

    patterns, scenes = load_all()
    if args.vocab:
        return run_vocab_report(scenes)
    if args.suggest > 0:
        suggest_briefs(patterns, scenes, args.suggest, args.include_drafts)
        return 0
    print_report(patterns, scenes, args.include_drafts)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
