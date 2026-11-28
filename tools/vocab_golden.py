#!/usr/bin/env python3
"""Golden tests for Core 1000 vocabulary pitch accents and shared mora counter."""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import MORA_TEST_TABLE, count_morae  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
VOCAB_PATH = ROOT / 'data' / 'vocab.json'

# Spec §1 golden table: (word, expected_primary_accent)
GOLDEN_ACCENTS: list[tuple[str, int]] = [
    ('箸', 1),
    ('橋', 2),
    ('端', 0),
    ('食べる', 2),
    ('思う', 2),
    ('言う', 0),
    ('見る', 1),
    ('する', 0),
    ('ある', 1),
    ('怖い', 2),
    ('可愛い', 3),
    ('やばい', 2),
    ('時計', 0),
    ('大丈夫', 3),
    ('今日', 1),
    ('雨', 1),
    ('ちょっと', 1),
    ('めっちゃ', 1),
    ('マジ', 1),
]


def main() -> int:
    errors: list[str] = []

    for reading, expected in MORA_TEST_TABLE:
        got = count_morae(reading)
        if got != expected:
            errors.append(f'mora count mismatch for "{reading}": expected {expected}, got {got}')

    vocab = json.loads(VOCAB_PATH.read_text(encoding='utf-8'))
    if len(vocab) != 1000:
        errors.append(f'Expected 1000 entries in vocab.json, got {len(vocab)}')

    by_word = {e['word']: e for e in vocab}
    for word, expected_primary in GOLDEN_ACCENTS:
        entry = by_word.get(word)
        if not entry:
            errors.append(f'Missing golden word "{word}" in data/vocab.json')
            continue
        acc = entry.get('accent', [])
        if not acc or acc[0] != expected_primary:
            errors.append(f'Golden accent mismatch for "{word}": expected primary {expected_primary}, got {acc}')

    # Check multi-accent preservation on ちょっと
    chotto = by_word.get('ちょっと')
    if chotto and chotto.get('accent') != [1, 0, 3]:
        errors.append(f'Expected ちょっと accent [1, 0, 3], got {chotto.get("accent")}')

    if errors:
        print(f'FAIL: {len(errors)} golden test failure(s):')
        for err in errors:
            print('  -', err)
        return 1

    print(f'OK: {len(MORA_TEST_TABLE)} mora tests + {len(GOLDEN_ACCENTS)} golden pitch accents passed ({len(vocab)} entries).')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
