#!/usr/bin/env python3
"""Generate content-hashed neural Japanese MP3 files via edge-tts and prune stale files.

Uses atomic writes (.mp3.part -> os.replace) so interrupted runs never leave truncated MP3s.

Usage:
  .venv/bin/python tools/gen_audio.py
  .venv/bin/python tools/gen_audio.py --force   # regenerate all files
"""

import argparse
import asyncio
import json
import os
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
        part_path = out_path.with_suffix('.mp3.part')
        try:
            comm = edge_tts.Communicate(text=text, voice=voice, pitch=pitch)
            await comm.save(str(part_path))
            if not part_path.exists() or part_path.stat().st_size < 100:
                raise RuntimeError(f'Empty audio returned for "{text}"')
            os.replace(part_path, out_path)
        except Exception:
            if part_path.exists():
                part_path.unlink(missing_ok=True)
            raise


def prune_orphans(referenced: set[Path]) -> int:
    if not AUDIO_DIR.exists():
        return 0
    removed = 0
    for part in AUDIO_DIR.rglob('*.part'):
        part.unlink(missing_ok=True)
        removed += 1
    for mp3 in AUDIO_DIR.rglob('*.mp3'):
        if mp3.resolve() not in referenced:
            mp3.unlink()
            removed += 1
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

    failures: list[tuple[Path, BaseException]] = []
    if jobs:
        sem = asyncio.Semaphore(6)
        tasks = [synth_one(sem, text, voice, pitch, out_path) for (text, voice, pitch, out_path) in jobs]
        results = await asyncio.gather(*tasks, return_exceptions=True)
        for (_, _, _, out_path), res in zip(jobs, results):
            if isinstance(res, BaseException):
                failures.append((out_path, res))

    if failures:
        print(f'ERROR: {len(failures)} audio file(s) failed to generate:', file=sys.stderr)
        for path, err in failures:
            print(f'  - {path.relative_to(ROOT)}: {err}', file=sys.stderr)
        prune_orphans(referenced)
        return 1

    removed = prune_orphans(referenced)
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    manifest_path = AUDIO_DIR / 'manifest.json'
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

    sizes: dict[str, int] = {}
    for rel_url in sorted(set(manifest.values())):
        mp3_file = ROOT / rel_url.removeprefix('./')
        if mp3_file.is_file():
            sizes[rel_url] = mp3_file.stat().st_size
    sizes_path = AUDIO_DIR / 'sizes.json'
    sizes_path.write_text(json.dumps(sizes, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

    print(
        f'Wrote {manifest_path.relative_to(ROOT)} ({len(manifest)} entries) and '
        f'{sizes_path.relative_to(ROOT)} ({len(sizes)} files, {sum(sizes.values()) / (1024 * 1024):.1f} MB total; '
        f'pruned {removed} orphan/part files).'
    )
    return 0


if __name__ == '__main__':
    raise SystemExit(asyncio.run(main()))
