#!/usr/bin/env python3
"""Link scene lines and breakdown surfaces to Core 1000 vocab IDs in data/vocab-links.json.

Run from .venv after editing scenes or data/vocab.json:
  .venv/bin/python tools/link_vocab.py
"""

import json
import sys
from pathlib import Path

import fugashi

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import strip_ruby  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
VOCAB_PATH = ROOT / 'data' / 'vocab.json'
VIBES_PATH = ROOT / 'data' / 'vibes-scenes.json'
SPEAK_PATH = ROOT / 'data' / 'speak-scenes.json'
OUT_PATH = ROOT / 'data' / 'vocab-links.json'

SKIP_POS1 = {'助詞', '助動詞', '補助記号', '記号', '空白'}


def extract_vocab_ids(
    text: str,
    tagger: fugashi.Tagger,
    by_lemma: dict[str, list[dict]],
    multi_token_entries: list[dict],
) -> list[str]:
    found: list[str] = []
    seen: set[str] = set()

    for tok in tagger(text):
        pos1 = tok.feature.pos1 or ''
        if pos1 in SKIP_POS1:
            continue
        lemma = (tok.feature.lemma or tok.surface).split('-')[0]
        candidates = by_lemma.get(lemma) or by_lemma.get(tok.surface)
        if not candidates:
            continue
        # Prefer exact surface/word match if multiple entries share a lemma
        chosen = next((c for c in candidates if c['word'] == tok.surface), candidates[0])
        if chosen['id'] not in seen:
            seen.add(chosen['id'])
            found.append(chosen['id'])

    # Also match multi-token manual entries (e.g. なんか, えっと) verbatim
    for entry in multi_token_entries:
        if entry['word'] in text and entry['id'] not in seen:
            seen.add(entry['id'])
            found.append(entry['id'])

    return found


def collect_scene_texts(vibes: list, speak: list) -> set[str]:
    texts: set[str] = set()
    for s in vibes:
        for line in s.get('lines', []):
            texts.add(strip_ruby(line['jp']))
            for bd in line.get('breakdown', []):
                if bd.get('surface'):
                    texts.add(bd['surface'])
    for s in speak:
        for turn in s.get('turns', []):
            texts.add(strip_ruby(turn['promptJp']))
            for bd in turn.get('promptBreakdown', []):
                if bd.get('surface'):
                    texts.add(bd['surface'])
            for rep in turn.get('replies', []):
                texts.add(strip_ruby(rep['jp']))
                for bd in rep.get('breakdown', []):
                    if bd.get('surface'):
                        texts.add(bd['surface'])
    return texts


def main() -> int:
    vocab = json.loads(VOCAB_PATH.read_text(encoding='utf-8'))
    vibes = json.loads(VIBES_PATH.read_text(encoding='utf-8'))
    speak = json.loads(SPEAK_PATH.read_text(encoding='utf-8'))

    tagger = fugashi.Tagger()
    by_lemma: dict[str, list[dict]] = {}
    multi_token: list[dict] = []

    for entry in vocab:
        by_lemma.setdefault(entry['lemma'], []).append(entry)
        if entry['word'] != entry['lemma']:
            by_lemma.setdefault(entry['word'], []).append(entry)
        if len(list(tagger(entry['word']))) > 1:
            multi_token.append(entry)

    texts = sorted(collect_scene_texts(vibes, speak))
    links: dict[str, list[str]] = {}
    non_empty = 0
    for txt in texts:
        ids = extract_vocab_ids(txt, tagger, by_lemma, multi_token)
        links[txt] = ids
        if ids:
            non_empty += 1

    OUT_PATH.write_text(json.dumps(links, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'Wrote {OUT_PATH.relative_to(ROOT)} ({len(links)} texts, {non_empty} linked to Core 1000 words).')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
