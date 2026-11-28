# PeraPera (`jp-project`)

A calm, motivation-first Japanese listening & speaking web app — built to go from *"listening by vibes"* to actually understanding and speaking natural Japanese (**ペラペラになりたい**).

## What’s Inside
- **Vibes → Decode & Background Radio:** 41 curated scenes across Japan Trip situations, Watch Talk (microbrands to vintage/luxury), and a 12-episode Core 1000 Podcast series (~64 min of high-frequency everyday Japanese, ~97 min of total continuous Background Radio for headphones).
- **Speak in Japan:** Real conversational mini-scenarios (izakaya counter small talk, trying on a watch in Ginza, browsing vintage watches, shinkansen tickets, pharmacy help, neighborhood café, onsen, konbini, and more). Compare natural reply styles and practice speaking with a timed shadowing bar.
- **Local Mic Check & Compare:** Record yourself speaking any line right in the browser (`MediaRecorder`), play it back, or run **Compare (Native → Me)** — stays 100% in browser memory, never uploaded.
- **My Phrase Vault & Pitch Accent:** Zero forced vocab lists — only phrases you ★ save from scenes, with pocket-ready Audio Shuffle, a calm *"Patterns you've met"* explorer, and **Tokyo-standard pitch accent (高低アクセント)** diagrams inside every breakdown drawer and Vault card.
- **Neural Multi-Speaker Audio & Offline PWA:** Pre-generated MP3s via `edge-tts` (`ja-JP-KeitaNeural` & `ja-JP-NanamiNeural`) with one-tap offline caching, automatic fallback to browser `speechSynthesis`, keyboard shortcuts (`Space`, `S`, `L`, `←/→`, `F`, `Esc`), and mobile swipe turn navigation.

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
.venv/bin/python tools/gen_audio.py && .venv/bin/python tools/link_vocab.py && python3 tools/stamp_sw.py && python3 tools/validate.py
```

To regenerate `icons/icon.svg` and the PNG app icons (macOS native CoreText/CoreGraphics):
```bash
swift -module-cache-path /tmp/swift-cache tools/gen_icons.swift
```

To test the service worker locally on `localhost`, append `?sw=1` (e.g. `http://localhost:8080/?sw=1`).

## Deploy
Push to `main` and enable **GitHub Pages** (Deploy from branch `main`, root `/`) or connect the repo to **Cloudflare Pages** (no build command needed, output directory `.`).
