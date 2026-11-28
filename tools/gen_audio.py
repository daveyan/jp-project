#!/usr/bin/env python3
"""Generate content-hashed neural Japanese MP3 files via edge-tts and prune stale files.

Usage:
  .venv/bin/python tools/gen_audio.py
  .venv/bin/python tools/gen_audio.py --force   # regenerate all files
"""

import argparse
import asyncio
import json
import sys
from pathlib import Path

import edge_tts

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import expected_audio_entries  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
AUDIO_DIR = ROOT / 'audio'


async def synth_one(sem: asyncio.Semaphore, text: str, voice: str, pitch: str, out_path: Path) -> None:
    async with sem:
        out_path.parent.mkdir(parents=True, exist_ok=True)
        comm = edge_tts.Communicate(text=text, voice=voice, pitch=pitch)
        await comm.save(str(out_path))


def prune_orphans(referenced: set[Path]) -> int:
    if not AUDIO_DIR.exists():
        return 0
    removed = 0
    for mp3 in AUDIO_DIR.rglob('*.mp3'):
        if mp3.resolve() not in referenced:
            mp3.unlink()
            removed += 1
    # Clean up empty scene subdirectories
    for subdir in sorted(AUDIO_DIR.rglob('*'), reverse=True):
        if subdir.is_dir() and not any(subdir.iterdir()):
            subdir.rmdir()
    return removed


async def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--force', action='store_true', help='Regenerate existing MP3 files')
    args = parser.parse_args()

    vibes = json.loads((ROOT / 'data' / 'vibes-scenes.json').read_text(encoding='utf-8'))
    speak = json.loads((ROOT / 'data' / 'speak-scenes.json').read_text(encoding='utf-8'))

    entries = expected_audio_entries(vibes, speak)
    manifest: dict[str, str] = {}
    referenced: set[Path] = set()
    jobs: list[tuple[str, str, str, Path]] = []

    for key, text, voice, pitch, rel_path in entries:
        out_path = AUDIO_DIR / rel_path
        manifest[key] = f'./audio/{rel_path}'
        referenced.add(out_path.resolve())
        if args.force or not out_path.exists() or out_path.stat().st_size < 100:
            jobs.append((text, voice, pitch, out_path))

    print(f'Total audio entries: {len(manifest)} ({len(jobs)} to generate)')

    if jobs:
        sem = asyncio.Semaphore(6)
        tasks = [synth_one(sem, text, voice, pitch, out_path) for (text, voice, pitch, out_path) in jobs]
        await asyncio.gather(*tasks)

    removed = prune_orphans(referenced)
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    manifest_path = AUDIO_DIR / 'manifest.json'
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'Wrote {manifest_path.relative_to(ROOT)} ({len(manifest)} entries, pruned {removed} orphan MP3s).')
    return 0


if __name__ == '__main__':
    raise SystemExit(asyncio.run(main()))
