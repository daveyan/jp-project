# PeraPera (`jp-project`)

A calm, motivation-first Japanese listening & speaking web app — built to go from *"listening by vibes"* to actually understanding and speaking natural Japanese (**ペラペラになりたい**).

## What’s Inside (Phase 1)
- **Vibes → Decode:** Short 2-minute Japan Talk, Watch Talk (microbrands to vintage/luxury), and VTuber stream scenes. Listen audio-first, reveal Japanese with toggleable furigana, tap underlined slang/vocab for nuance notes, and shadow lines out loud.
- **Speak in Japan:** Real conversational mini-scenarios (izakaya counter small talk, trying on a watch in Ginza, geeking out with a collector, neighborhood café, VTuber pop-up event). Compare natural reply styles and practice speaking with a timed shadowing bar.
- **My Phrase Vault:** Zero forced vocab lists — only phrases you ★ save from scenes, with pocket-ready Audio Shuffle.
- **Neural Multi-Speaker Audio:** Pre-generated MP3s via `edge-tts` (`ja-JP-KeitaNeural` & `ja-JP-NanamiNeural`) with automatic fallback to browser `speechSynthesis`.

## Run Locally
Because the app uses native ES modules and `fetch()` for JSON scene packs, serve the folder over HTTP:
```bash
python3 -m http.server 8080
```
Then visit `http://localhost:8080`.

## Adding Scenes, Updating SW & Regenerating Assets
First-time setup for neural audio generation (only needed when adding or editing scenes):
```bash
python3 -m venv .venv
.venv/bin/pip install edge-tts
```

After editing `data/vibes-scenes.json`, `data/speak-scenes.json`, or any app file:
```bash
.venv/bin/python tools/gen_audio.py && python3 tools/stamp_sw.py && python3 tools/validate.py
```

To regenerate `icons/icon.svg` and the PNG app icons (macOS native CoreText/CoreGraphics):
```bash
swift -module-cache-path /tmp/swift-cache tools/gen_icons.swift
```

To test the service worker locally on `localhost`, append `?sw=1` (e.g. `http://localhost:8080/?sw=1`).

## Deploy
Push to `main` and enable **GitHub Pages** (Deploy from branch `main`, root `/`) or connect the repo to **Cloudflare Pages** (no build command needed, output directory `.`).
