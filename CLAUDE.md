# PeraPera (`jp-project`) — Tandem Guide for Antigravity & Claude Code

A motivation-first Japanese listening & speaking web app built for a learner who loves watches (microbrands to luxury), travels to Japan yearly wanting to speak naturally (**ペラペラになりたい**), and wants high-frequency Core 1000 podcasts for effortless daily listening.

Zero-build static ES modules (`index.html`, `style.css`, `src/`, `data/*.json`). Every path is relative (`./`) so it deploys cleanly to GitHub Pages or Cloudflare Pages.

## Core Design Rules (Do Not Break)
1. **Zero backlog, zero guilt:** Never add "Due: N" counters, `0 / 2,740` denominators, or punitive streak walls.
2. **2-minute complete wins:** Home opens with one clear *"Today's 2-min scene"* action.
3. **Real spoken Japanese:** Favor contractions (`てる`, `ちゃう`, `じゃん`, `〜っけ`), natural fillers (`なんか`, `ていうか`, `マジで`), and tone nuance notes over textbook drills.
4. **Earned Phrase Vault:** Users never grind pre-loaded word lists; the Vault only holds expressions they starred inside scenes.
5. **Pocket listening:** Full Scene playback and Vault Audio Shuffle continue playing when the screen locks (with `MediaSession` controls).

## Architecture
- `index.html` — App shell (`./` relative assets, no-flash theme init, SVG seal icon, `<meta name="robots" content="noindex, nofollow">`).
- `style.css` — Design tokens (warm light & dark themes) and self-hosted `@font-face` for Plus Jakarta Sans (`fonts/plus-jakarta-sans-latin.woff2`).
- `manifest.json` & `icons/` — Installable PWA manifest with Android shortcuts (`Today's scene`, `Phrase Vault`), vector `icon.svg`, adaptive `icon-maskable-512.png`, `icon-192.png`, `icon-512.png`, and opaque `apple-touch-icon.png`.
- `sw.js` — Service worker with atomic versioned shell cache (`perapera-shell-${VERSION}`), content-hashed audio cache (`perapera-audio`) with `206 Partial Content` Range handling, and manual `SKIP_WAITING` update flow.
- `data/vibes-scenes.json` — Mode 1 (`vibes`) scenes (pure JSON).
- `data/speak-scenes.json` — Mode 2 (`speak`) scenes (pure JSON).
- `data/patterns.json` — Behind-the-scenes curriculum spine (~69 N5/N4 + casual spoken patterns with `base` textbook links).
- `data/vocab.json`, `data/vocab-overrides.json`, `data/vocab-links.json`, `data/VOCAB_SOURCES.md` — Behind-the-scenes Core 1000 vocabulary with Tokyo-standard UniDic pitch accents (CC BY-SA 4.0) and scene/breakdown links.
- `data/index.js` — Loads both scene packs + `patterns.json` via top-level `await fetch(...)` with graceful `LOAD_ERROR` fallback; lazily loads `vocab.json` + `vocab-links.json` via `loadVocab()`; drops `status: "draft"` scenes unless `?drafts=1`.
- `src/vocab.js` — Shared mora splitter (`splitMorae`, `countMorae`) and Tokyo pitch pattern calculator (`pitchPattern`).
- `src/views/pitch-view.js` — Accessible pitch accent diagrams (overline, downstep hook, ghost particle) rendered in breakdown drawers and Vault cards.
- `src/state.js` — `localStorage` persistence (`perapera.state.v1`), `normalize()`, backup export/merge, cross-tab `reloadState()`, completed scenes, Vault CRUD, settings.
- `src/ui.js` — Transient UI state, `clearPlaybackState`, `initSceneState`, toast notifications (including persistent action toasts).
- `src/router.js` — Hash router (`#home`, `#scenes`, `#scene/<id>`, `#vault`) using `history.replaceState` for tab switches and pushState for opening scenes.
- `src/jp.js` — `{漢字|よみ}` ruby parser and non-overlapping longest-first breakdown aligner (`renderJp`, `toPlain`).
- `src/audio.js` — Hybrid audio engine: single reusable `HTMLAudioElement` for Neural TTS MP3s + `speechSynthesis` fallback + `MediaSession` artwork & pause/resume/scene-skip handlers + live-only offline audio prefetching (`perapera-audio`, exact sizes from `audio/sizes.json`) + `audioKeys`.
- `src/mic.js` — Local Mic Check (`MediaRecorder`) for recording yourself, playing back, and comparing Native → Me (100% in browser memory, never uploaded).
- `src/platform.js` — Theme application, PWA platform detection, persistent storage, idle scene prefetch, quiet install prompt, and per-tab safe Service Worker update banner.
- `src/backup.js` — JSON backup export, native Share Sheet handoff, and safe merge import.
- `src/actions.js` — Delegated UI action handlers (`createActions`) for navigation, preferences, Vault, Vibes/Radio, Speak, and Mic Check/Compare.
- `src/views/components.js` — Shared view helpers (`catClass`, `renderPlayerTop`, `renderBreakdownDrawer`, `shadowLabel`, `renderShadowBar`).
- `src/views/*.js` — View render functions (`home`, `scenes`, `vibes`, `speak`, `vault`) that read `getState()` directly.
- `src/main.js` — Lean entry point: focus preservation, rendering, event delegation, interactive-safe keyboard shortcuts (`Space`, `S`, `L`, `←/→`, `F`, `Esc`), and Speak mobile swipe navigation.
- `tools/common.py` — Shared audio-key contract, speaker voice table, and SHA-1 content hashing.
- `tools/validate.py` — Zero-dependency validator for scene JSON schema, `{漢字|よみ}` markup, breakdown overlap detection, audio manifest freshness, and `sw.js` stamp freshness.
- `tools/gen_audio.py` — Generates content-hashed multi-speaker Japanese neural MP3s via `edge-tts` (atomic `.part` writes), writes `audio/manifest.json`, and prunes orphaned MP3s.
- `tools/stamp_sw.py` — Zero-dependency script that stamps `sw.js` with `VERSION` (SHA-1 of shell files) and `SHELL`.
- `tools/gen_icons.swift` — Generates `icons/icon.svg` (CoreText `ぺら` paths) and raster PNG icons.
- `tools/build_vocab.py` — Builds `data/vocab.json` (1,000 Core spoken words with UniDic pitch accents + `data/vocab-overrides.json`).
- `tools/link_vocab.py` — Links scene lines and breakdown surfaces to Core 1000 IDs in `data/vocab-links.json`.
- `tools/vocab_golden.py` — Golden test table verifying mora counts and key pitch accents (`箸`/`橋`/`端`, `食べる`, `時計`, `ちょっと`, etc.).
- `tools/coverage.py` — Behind-the-scenes coverage report (patterns + Core 1000 vocab) & `--suggest N` gap-filling scene brief generator (plus optional `--vocab` check using `tools/vocab_allow.txt`).

## Writing a New Scene
- **Length:** `vibes` = 5 lines (or 20–25 lines for a 5-min podcast episode). `speak` = 2–3 turns with 2+ replies each.
- **Recipe:** Run `python3 tools/coverage.py --suggest 3` to get bundles of `1 ★ N5 review + 2 N4 target + 1 casual-layer`. Every id in `scene.patterns` (2–5 ids) must appear on at least one breakdown's `pattern` field ("Teach what you tag").
- **Honest level:** No tagged pattern's level may exceed `scene.level` (`N5 < N4 < N3 < N2`).
- **Register:** Friends, streamers, and collectors use casual Japanese. Shop staff use polite Japanese, and replies to staff should be polite/neutral. Keep each speaker consistent throughout.
- **Breakdowns:** 2–3 per line (4 max). `reading` in hiragana, `nuance` in one concise sentence. For contractions, the nuance must name the textbook form (e.g., `casual 〜てしまう`).
- **Draft workflow:** New scenes start with `"status": "draft"` (previewable at `?drafts=1` with real neural MP3 audio). The other agent runs the cross-agent check (naturalness, register, furigana, breakdowns, honest tags, English) before flipping to `"status": "live"`.

## Scene JSON Schema
Allowed categories: `"japan"`, `"watches"`, `"core"`.

Every Japanese string (`jp`, `promptJp`) must wrap **every kanji** in `{漢字|よみ}` (e.g., `{文字盤|もじばん}`, `{試着|しちゃく}`).

### Breakdown Item
```json
{
  "surface": "裏スケ",
  "reading": "うらすけ",
  "meaning": "exhibition / see-through caseback",
  "nuance": "Short for 裏スケルトン—everyday Japanese watch collector slang!"
}
```
`surface` must appear in the plain text (ruby stripped) of its line and must not overlap another breakdown item on the same line.

### Mode 1 (`vibes`) — `data/vibes-scenes.json`
```json
{
  "id": "vibes-japan-ramen-recs",
  "mode": "vibes",
  "category": "japan",
  "vibeTag": "Japan Talk",
  "title": "Local Ramen & Neighborhood Recs",
  "subtitle": "...",
  "minutes": 2,
  "context": "...",
  "lines": [
    { "speaker": "Kenji", "jp": "...", "en": "...", "breakdown": [] }
  ]
}
```

### Mode 2 (`speak`) — `data/speak-scenes.json`
Each turn must have **at least 2 replies**, and every reply `id` must be unique within the scene.
```json
{
  "id": "speak-watches-boutique",
  "mode": "speak",
  "category": "watches",
  "vibeTag": "Watch Talk",
  "title": "Trying On a Watch in Ginza",
  "subtitle": "...",
  "minutes": 3,
  "context": "...",
  "turns": [
    {
      "speaker": "Boutique Staff",
      "promptJp": "...",
      "promptEn": "...",
      "promptBreakdown": [],
      "replies": [
        {
          "id": "wb-1a",
          "style": "Ask to Try On",
          "tone": "Sweet Spot",
          "jp": "...",
          "en": "...",
          "nuance": "...",
          "breakdown": []
        }
      ]
    }
  ]
}
```

## Audio Key Contract (`src/audio.js` ↔ `tools/common.py`)
- Vibes line: `"{sceneId}:line:{idx}"` → `./audio/{sceneId}/line-{idx}-{hash}.mp3`
- Speak prompt: `"{sceneId}:turn:{idx}:prompt"` → `./audio/{sceneId}/turn-{idx}-prompt-{hash}.mp3`
- Speak reply: `"{sceneId}:turn:{idx}:{replyId}"` → `./audio/{sceneId}/turn-{idx}-{replyId}-{hash}.mp3`
- Single phrase / Vault item: `"text:{plain}"` → `./audio/phrases/{hash}.mp3`

`hash` is `sha1(f"{voice}|{pitch}|{text}")[:10]`. Always run the full check pipeline after editing app files or scenes:
```bash
.venv/bin/python tools/gen_audio.py && .venv/bin/python tools/link_vocab.py && python3 tools/stamp_sw.py && python3 tools/validate.py
```

## Local Dev
Serve via any static server (ES modules + JSON fetch require HTTP, not `file://`):
```bash
python3 -m http.server 8080
```
Then open `http://localhost:8080`.
