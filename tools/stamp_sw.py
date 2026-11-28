#!/usr/bin/env python3
"""Stamp sw.js with a deterministic content hash VERSION and full SHELL precache list.

Zero external dependencies. Run after editing any app file or generating audio:
  python3 tools/stamp_sw.py
"""

import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SW_PATH = ROOT / 'sw.js'

BEGIN_MARKER = '// BEGIN GENERATED (tools/stamp_sw.py — do not edit)'
END_MARKER = '// END GENERATED'


def collect_shell_files() -> list[str]:
    """Return sorted relative paths (without leading ./) to include in SHELL."""
    paths: set[str] = set()

    for top in ('index.html', 'style.css', 'manifest.json', 'audio/manifest.json', 'audio/sizes.json'):
        if (ROOT / top).is_file():
            paths.add(top)

    for pattern in ('src/**/*.js', 'data/*.js', 'data/*.json', 'icons/*', 'fonts/*'):
        for p in ROOT.glob(pattern):
            if p.is_file() and not p.name.startswith('.'):
                paths.add(p.relative_to(ROOT).as_posix())

    return sorted(paths)


def compute_sw_stamp() -> tuple[str, list[str]]:
    rel_files = collect_shell_files()
    h = hashlib.sha1()
    for rel in rel_files:
        h.update(rel.encode('utf-8'))
        h.update(b'\0')
        h.update((ROOT / rel).read_bytes())
        h.update(b'\0')
    version = h.hexdigest()[:10]
    shell = ['./'] + [f'./{rel}' for rel in rel_files]
    return version, shell


def format_generated_block(version: str, shell: list[str]) -> str:
    shell_lines = ',\n'.join(f'  {json.dumps(item)}' for item in shell)
    return (
        f'{BEGIN_MARKER}\n'
        f"const VERSION = '{version}';\n"
        f'const SHELL = [\n'
        f'{shell_lines}\n'
        f'];\n'
        f'{END_MARKER}'
    )


def main() -> int:
    if not SW_PATH.exists():
        print('ERROR: sw.js not found', file=sys.stderr)
        return 1

    src = SW_PATH.read_text(encoding='utf-8')
    start = src.find(BEGIN_MARKER)
    end = src.find(END_MARKER)
    if start == -1 or end == -1 or end < start:
        print('ERROR: Missing BEGIN/END GENERATED markers in sw.js', file=sys.stderr)
        return 1

    version, shell = compute_sw_stamp()
    block = format_generated_block(version, shell)
    updated = src[:start] + block + src[end + len(END_MARKER) :]
    SW_PATH.write_text(updated, encoding='utf-8')
    print(f'Stamped sw.js: VERSION={version} ({len(shell)} shell entries)')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
