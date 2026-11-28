#!/usr/bin/env python3
"""Zero-dependency validator for PeraPera JSON scene packs and audio manifest.

Checks:
- Valid JSON in data/vibes-scenes.json and data/speak-scenes.json
- Unique scene IDs, allowed categories, required fields
- Unique reply IDs within each speak scene, at least 2 replies per turn
- Balanced {漢字|よみ} ruby markup with zero bare kanji outside ruby braces
- Every breakdown surface matches plain text AND gets an interactive tap target
  (no silent drops from overlapping breakdown spans)
- audio/manifest.json freshness: every expected key exists, file exists & non-empty,
  and filename hash matches current text + voice + pitch
"""

import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (  # noqa: E402
    ALLOWED_CATEGORIES,
    KANJI_RE,
    RUBY_RE,
    expected_audio_entries,
    strip_ruby,
)
from stamp_sw import compute_sw_stamp  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
TOKEN_RE = re.compile(r'\{([^|{}]+)\|([^|{}]+)\}|.')


def parse_atoms(jp: str) -> tuple[list[dict], str]:
    atoms = []
    plain = ''
    for m in TOKEN_RE.finditer(jp):
        start = len(plain)
        if m.group(1) is not None:
            base = m.group(1)
            plain += base
            atoms.append({'base': base, 'ruby': m.group(2), 'start': start, 'end': len(plain)})
        else:
            ch = m.group(0)
            plain += ch
            atoms.append({'base': ch, 'ruby': None, 'start': start, 'end': len(plain)})
    return atoms, plain


def check_jp_markup(text: str, where: str, errors: list[str]) -> str:
    depth = 0
    for ch in text:
        if ch == '{':
            depth += 1
            if depth > 1:
                errors.append(f'{where}: nested "{{" in "{text}"')
        elif ch == '}':
            depth -= 1
            if depth < 0:
                errors.append(f'{where}: stray "}}" in "{text}"')
    if depth != 0:
        errors.append(f'{where}: unclosed "{{" in "{text}"')

    for m in re.finditer(r'\{([^}]*)\}', text):
        inner = m.group(1)
        if inner.count('|') != 1:
            errors.append(f'{where}: malformed ruby block "{{{inner}}}"')
        else:
            base, reading = inner.split('|')
            if not base.strip() or not reading.strip():
                errors.append(f'{where}: empty base or reading in "{{{inner}}}"')

    without_ruby = RUBY_RE.sub('', text)
    bare = KANJI_RE.findall(without_ruby)
    if bare:
        errors.append(f'{where}: bare kanji without ruby {bare} in "{text}"')

    return strip_ruby(text)


def check_breakdowns(breakdowns: list, jp: str, plain: str, where: str, errors: list[str]) -> None:
    if not isinstance(breakdowns, list):
        errors.append(f'{where}: breakdown must be a list')
        return

    for idx, item in enumerate(breakdowns):
        for key in ('surface', 'reading', 'meaning', 'nuance'):
            if not item.get(key):
                errors.append(f'{where}.breakdown[{idx}]: missing "{key}"')
        surface = item.get('surface', '')
        if surface and surface not in plain:
            errors.append(
                f'{where}.breakdown[{idx}]: surface "{surface}" not found in plain text "{plain}"'
            )

    # Mirror src/jp.js longest-first non-overlapping placement to ensure no breakdown is silently dropped.
    atoms, atom_plain = parse_atoms(jp)
    ordered = sorted(
        [(idx, item) for idx, item in enumerate(breakdowns) if item.get('surface')],
        key=lambda pair: len(pair[1]['surface']),
        reverse=True,
    )
    occupied = [False] * len(atoms)

    for idx, item in ordered:
        surface = item['surface']
        placed = False
        search_from = 0
        while search_from < len(atom_plain):
            pos = atom_plain.find(surface, search_from)
            if pos == -1:
                break
            end_pos = pos + len(surface)
            first_atom = next((a_i for a_i, a in enumerate(atoms) if a['end'] > pos), -1)
            last_atom = first_atom
            while last_atom + 1 < len(atoms) and atoms[last_atom + 1]['start'] < end_pos:
                last_atom += 1
            if first_atom != -1 and not any(occupied[first_atom : last_atom + 1]):
                for k in range(first_atom, last_atom + 1):
                    occupied[k] = True
                placed = True
                break
            search_from = pos + 1
        if not placed and surface in plain:
            errors.append(
                f'{where}.breakdown[{idx}]: "{surface}" overlaps another breakdown and will never render a tap target'
            )


def check_audio_manifest(vibes: list, speak: list, errors: list[str]) -> None:
    manifest_path = ROOT / 'audio' / 'manifest.json'
    if not manifest_path.exists():
        errors.append('audio/manifest.json missing — run .venv/bin/python tools/gen_audio.py')
        return
    try:
        manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    except json.JSONDecodeError as exc:
        errors.append(f'audio/manifest.json invalid JSON: {exc}')
        return

    expected = expected_audio_entries(vibes, speak)
    expected_keys = set()
    for key, _text, _voice, _pitch, rel_path in expected:
        expected_keys.add(key)
        want_url = f'./audio/{rel_path}'
        got_url = manifest.get(key)
        if got_url != want_url:
            errors.append(
                f'audio/manifest.json stale for "{key}": expected "{want_url}", got "{got_url}" '
                '(run .venv/bin/python tools/gen_audio.py)'
            )
            continue
        mp3_path = ROOT / 'audio' / rel_path
        if not mp3_path.exists() or mp3_path.stat().st_size < 100:
            errors.append(f'Missing or empty audio file: audio/{rel_path}')

    extra_keys = set(manifest.keys()) - expected_keys
    if extra_keys:
        errors.append(f'audio/manifest.json has {len(extra_keys)} stale key(s); rerun tools/gen_audio.py')


def check_sw_stamp(errors: list[str]) -> None:
    sw_path = ROOT / 'sw.js'
    if not sw_path.exists():
        errors.append('sw.js missing')
        return
    src = sw_path.read_text(encoding='utf-8')
    want_version, _want_shell = compute_sw_stamp()
    m = re.search(r"const VERSION = '([0-9a-f]+)';", src)
    if not m:
        errors.append('sw.js missing stamped VERSION — run python3 tools/stamp_sw.py')
        return
    got_version = m.group(1)
    if got_version != want_version:
        errors.append(
            f'sw.js stamp is stale (got {got_version}, expected {want_version}) — run python3 tools/stamp_sw.py'
        )


def main() -> int:
    skip_audio = '--no-audio' in sys.argv
    errors: list[str] = []
    seen_ids: set[str] = set()

    vibes = json.loads((ROOT / 'data' / 'vibes-scenes.json').read_text(encoding='utf-8'))
    speak = json.loads((ROOT / 'data' / 'speak-scenes.json').read_text(encoding='utf-8'))

    total_lines = 0
    total_breakdowns = 0

    for scene in vibes + speak:
        sid = scene.get('id', '<missing>')
        if sid in seen_ids:
            errors.append(f'Duplicate scene id: {sid}')
        seen_ids.add(sid)

        for req in ('id', 'mode', 'category', 'vibeTag', 'title', 'subtitle', 'minutes', 'context'):
            if not scene.get(req):
                errors.append(f'{sid}: missing required field "{req}"')

        cat = scene.get('category')
        if cat not in ALLOWED_CATEGORIES:
            errors.append(f'{sid}: invalid category "{cat}" (expected one of {sorted(ALLOWED_CATEGORIES)})')

        if scene.get('mode') == 'vibes':
            lines = scene.get('lines', [])
            if not lines:
                errors.append(f'{sid}: vibes scene has no lines')
            for i, line in enumerate(lines):
                where = f'{sid}.lines[{i}]'
                jp = line.get('jp', '')
                plain = check_jp_markup(jp, where, errors)
                if not line.get('speaker'):
                    errors.append(f'{where}: missing speaker')
                if not line.get('en'):
                    errors.append(f'{where}: missing English translation')
                bd = line.get('breakdown', [])
                check_breakdowns(bd, jp, plain, where, errors)
                total_lines += 1
                total_breakdowns += len(bd)

        elif scene.get('mode') == 'speak':
            turns = scene.get('turns', [])
            if not turns:
                errors.append(f'{sid}: speak scene has no turns')
            seen_reply_ids: set[str] = set()
            for i, turn in enumerate(turns):
                where = f'{sid}.turns[{i}]'
                pjp = turn.get('promptJp', '')
                plain = check_jp_markup(pjp, f'{where}.promptJp', errors)
                if not turn.get('speaker'):
                    errors.append(f'{where}: missing speaker')
                if not turn.get('promptEn'):
                    errors.append(f'{where}: missing promptEn')
                pbd = turn.get('promptBreakdown', [])
                check_breakdowns(pbd, pjp, plain, f'{where}.prompt', errors)
                total_lines += 1
                total_breakdowns += len(pbd)

                replies = turn.get('replies', [])
                if len(replies) < 2:
                    errors.append(f'{where}: speak turn must have at least 2 replies (got {len(replies)})')
                for j, rep in enumerate(replies):
                    rwhere = f'{where}.replies[{j}]'
                    rid = rep.get('id', '')
                    if rid in seen_reply_ids:
                        errors.append(f'{rwhere}: duplicate reply id "{rid}" in scene "{sid}"')
                    seen_reply_ids.add(rid)
                    rjp = rep.get('jp', '')
                    rplain = check_jp_markup(rjp, f'{rwhere}.jp', errors)
                    for req in ('id', 'style', 'tone', 'en', 'nuance'):
                        if not rep.get(req):
                            errors.append(f'{rwhere}: missing "{req}"')
                    rbd = rep.get('breakdown', [])
                    check_breakdowns(rbd, rjp, rplain, rwhere, errors)
                    total_lines += 1
                    total_breakdowns += len(rbd)
        else:
            errors.append(f'{sid}: unknown mode "{scene.get("mode")}"')

    if not skip_audio:
        check_audio_manifest(vibes, speak, errors)

    check_sw_stamp(errors)

    if errors:
        print(f'FAIL: {len(errors)} issue(s) found:')
        for e in errors:
            print('  -', e)
        return 1

    print(
        f'OK: {len(vibes)} vibes scenes, {len(speak)} speak scenes, '
        f'{total_lines} Japanese lines, {total_breakdowns} tappable breakdowns'
        + ('' if skip_audio else ', audio manifest & sw.js stamp fresh.')
    )
    return 0


if __name__ == '__main__':
    sys.exit(main())
