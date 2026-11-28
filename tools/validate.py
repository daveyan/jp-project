#!/usr/bin/env python3
"""Zero-dependency validator for PeraPera JSON scene packs, patterns, audio manifest, and sw.js.

Checks:
- Valid JSON in data/patterns.json, data/vibes-scenes.json, data/speak-scenes.json
- patterns.json: unique ids, valid base references, valid level/register/kind/priority,
  valid {漢字|よみ} markup on example, non-empty match list
- Scenes: unique ids, allowed categories, required fields, valid level/status, 2-5 known patterns
- Teach what you tag: every id in scene.patterns must appear on at least one breakdown `pattern`
- Honest level: no tagged pattern's level may exceed scene.level (N5 < N4 < N3 < N2)
- Breakdown `pattern` ids must exist in patterns.json
- Speak scenes: unique reply ids per scene, at least 2 replies per turn
- Balanced {漢字|よみ} ruby markup with zero bare kanji outside ruby braces
- Non-overlapping breakdown surfaces matching plain text
- audio/manifest.json freshness and sw.js stamp freshness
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

LEVEL_ORDER = {'N5': 1, 'N4': 2, 'N3': 3, 'N2': 4}
ALLOWED_REGISTERS = {'polite', 'neutral', 'casual'}
ALLOWED_KINDS = {'grammar', 'contraction', 'sentence-ending', 'filler', 'reaction'}
ALLOWED_STATUSES = {'live', 'draft'}
RUBY_BASE_ONLY_KANJI_RE = re.compile(r'^[\u3400-\u4dbf\u4e00-\u9fff々ヶ]+$')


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
            elif not RUBY_BASE_ONLY_KANJI_RE.match(base):
                errors.append(f'{where}: non-kanji character in ruby base "{{{inner}}}"')

    without_ruby = RUBY_RE.sub('', text)
    bare = KANJI_RE.findall(without_ruby)
    if bare:
        errors.append(f'{where}: bare kanji without ruby {bare} in "{text}"')

    return strip_ruby(text)


def check_patterns(patterns: list, errors: list[str]) -> dict[str, dict]:
    by_id: dict[str, dict] = {}
    for idx, p in enumerate(patterns):
        pid = p.get('id', '')
        where = f'patterns[{idx}]({pid})'
        if not pid or not re.match(r'^[a-z0-9]+(?:-[a-z0-9]+)*$', pid):
            errors.append(f'{where}: id must be kebab-case')
        elif pid in by_id:
            errors.append(f'{where}: duplicate pattern id "{pid}"')
        else:
            by_id[pid] = p

        for req in ('label', 'level', 'register', 'kind', 'meaning', 'example'):
            if not p.get(req):
                errors.append(f'{where}: missing "{req}"')
        if p.get('level') not in LEVEL_ORDER:
            errors.append(f'{where}: invalid level "{p.get("level")}"')
        if p.get('register') not in ALLOWED_REGISTERS:
            errors.append(f'{where}: invalid register "{p.get("register")}"')
        if p.get('kind') not in ALLOWED_KINDS:
            errors.append(f'{where}: invalid kind "{p.get("kind")}"')
        if p.get('priority') not in (1, 2, 3):
            errors.append(f'{where}: priority must be 1, 2, or 3')
        if 'star' in p and not isinstance(p['star'], bool):
            errors.append(f'{where}: star must be a boolean')
        matches = p.get('match')
        if not isinstance(matches, list) or not matches or not all(isinstance(x, str) and x for x in matches):
            errors.append(f'{where}: match must be a non-empty list of strings')
        if p.get('example'):
            check_jp_markup(p['example'], f'{where}.example', errors)

    for pid, p in by_id.items():
        base = p.get('base')
        if base is not None and base not in by_id:
            errors.append(f'patterns({pid}): base "{base}" does not exist in patterns.json')

    return by_id


def check_breakdowns(
    breakdowns: list,
    jp: str,
    plain: str,
    where: str,
    pattern_map: dict[str, dict],
    used_patterns: set[str],
    errors: list[str],
) -> None:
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
        pat = item.get('pattern')
        if pat is not None:
            if pat not in pattern_map:
                errors.append(f'{where}.breakdown[{idx}]: unknown pattern "{pat}"')
            else:
                used_patterns.add(pat)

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

    sizes_path = ROOT / 'audio' / 'sizes.json'
    if not sizes_path.exists():
        errors.append('audio/sizes.json missing — run .venv/bin/python tools/gen_audio.py')
    else:
        try:
            sizes = json.loads(sizes_path.read_text(encoding='utf-8'))
            expected_urls = set(manifest.values())
            if not isinstance(sizes, dict) or set(sizes.keys()) != expected_urls:
                errors.append('audio/sizes.json out of sync with audio/manifest.json — rerun tools/gen_audio.py')
        except json.JSONDecodeError as exc:
            errors.append(f'audio/sizes.json invalid JSON: {exc}')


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
    skip_sw = '--no-sw' in sys.argv
    errors: list[str] = []
    seen_ids: set[str] = set()

    patterns = json.loads((ROOT / 'data' / 'patterns.json').read_text(encoding='utf-8'))
    pattern_map = check_patterns(patterns, errors)

    vibes = json.loads((ROOT / 'data' / 'vibes-scenes.json').read_text(encoding='utf-8'))
    speak = json.loads((ROOT / 'data' / 'speak-scenes.json').read_text(encoding='utf-8'))

    total_lines = 0
    total_breakdowns = 0
    live_count = 0
    draft_count = 0

    for scene in vibes + speak:
        sid = scene.get('id', '<missing>')
        if sid in seen_ids:
            errors.append(f'Duplicate scene id: {sid}')
        seen_ids.add(sid)

        for req in ('id', 'mode', 'category', 'vibeTag', 'title', 'subtitle', 'minutes', 'context', 'level', 'status', 'patterns'):
            if not scene.get(req):
                errors.append(f'{sid}: missing required field "{req}"')

        cat = scene.get('category')
        if cat not in ALLOWED_CATEGORIES:
            errors.append(f'{sid}: invalid category "{cat}" (expected one of {sorted(ALLOWED_CATEGORIES)})')

        level = scene.get('level')
        if level not in LEVEL_ORDER:
            errors.append(f'{sid}: invalid level "{level}"')

        status = scene.get('status')
        if status not in ALLOWED_STATUSES:
            errors.append(f'{sid}: invalid status "{status}"')
        elif status == 'live':
            live_count += 1
        else:
            draft_count += 1

        scene_pats = scene.get('patterns', [])
        if not isinstance(scene_pats, list) or not (2 <= len(scene_pats) <= 5):
            errors.append(f'{sid}: patterns must be a list of 2-5 pattern ids')
        elif len(set(scene_pats)) != len(scene_pats):
            errors.append(f'{sid}: duplicate entries in scene.patterns')

        used_patterns: set[str] = set()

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
                check_breakdowns(bd, jp, plain, where, pattern_map, used_patterns, errors)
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
                check_breakdowns(pbd, pjp, plain, f'{where}.prompt', pattern_map, used_patterns, errors)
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
                    check_breakdowns(rbd, rjp, rplain, rwhere, pattern_map, used_patterns, errors)
                    total_lines += 1
                    total_breakdowns += len(rbd)
        else:
            errors.append(f'{sid}: unknown mode "{scene.get("mode")}"')

        # Teach what you tag + Honest level checks (applies to every breakdown pattern too)
        if isinstance(scene_pats, list):
            for pid in scene_pats:
                if pid not in pattern_map:
                    errors.append(f'{sid}: unknown pattern id "{pid}" in scene.patterns')
                    continue
                if pid not in used_patterns:
                    errors.append(f'{sid}: tagged pattern "{pid}" is not referenced by any breakdown in this scene')

        if level in LEVEL_ORDER:
            all_scene_pats = set(scene_pats if isinstance(scene_pats, list) else []) | used_patterns
            for pid in sorted(all_scene_pats):
                if pid in pattern_map and LEVEL_ORDER[pattern_map[pid]['level']] > LEVEL_ORDER[level]:
                    errors.append(
                        f'{sid}: pattern "{pid}" is {pattern_map[pid]["level"]}, which exceeds scene level {level}'
                    )

    if not skip_audio:
        check_audio_manifest(vibes, speak, errors)

    if not skip_sw:
        check_sw_stamp(errors)

    if errors:
        print(f'FAIL: {len(errors)} issue(s) found:')
        for e in errors:
            print('  -', e)
        return 1

    print(
        f'OK: {len(pattern_map)} patterns, {len(vibes)} vibes + {len(speak)} speak scenes '
        f'({live_count} live, {draft_count} draft), {total_lines} lines, {total_breakdowns} breakdowns'
        + ('' if (skip_audio or skip_sw) else ', audio manifest & sw.js stamp fresh.')
    )
    return 0


if __name__ == '__main__':
    sys.exit(main())
