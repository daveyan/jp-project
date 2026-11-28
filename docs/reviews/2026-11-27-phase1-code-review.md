# Phase 1 Code Review — PeraPera (`jp-project`)

**Reviewer:** Claude Code · **Date:** 2026-11-27
**Snapshot reviewed:** working tree at ~21:40, including the neural-audio additions (`audio/`, `tools/gen_audio.py`, the hybrid `src/audio.js`). Nothing was committed at the time.
**Scope:** app structure, code and design against `plan.md`. **The dialog content wasn't reviewed** (the Japanese, translations and nuance notes).

Line numbers will drift as you edit, so each finding also names the function.

---

## 0. Before you start

1. **Commit the current tree as a baseline.** That way every fix below shows up as its own diff. Ask the user before committing.
2. After every change to `data/` or `tools/`, run `python3 tools/validate.py`.
3. **Leave these alone, they work well:** the module boundaries (`jp.js` / `audio.js` / `state.js` have no UI dependencies), `normalize()` in `state.js`, consistent `esc()` everywhere, token-based audio cancellation, the MP3 → `speechSynthesis` fallback and relative asset paths. The audio manifest currently covers every scene line, prompt and reply, and every path in it exists on disk.

---

## P1 — Bugs (fix these)

### 1.1 The Shadow button stays on "■ Stop" after a run finishes
- **Where:** `startShadow` in `src/main.js:219`. Button labels in `src/views/vibes.js:111-112` and `src/views/speak.js:233-234`.
- **Problem:** after `phase: 'done'`, `ui.shadow` is never cleared, so the button still says "■ Stop". The next click goes down the toggle-off branch and the user has to click twice to shadow again. Meanwhile the label says "Run it again".
- **Fix:** toggle off only while a run is active: `ui.shadow?.targetKey === targetKey && ui.shadow.phase !== 'done'`. Base the button label on `phase !== 'done'`. Keep the bar showing the done message.
- **Done when:** listen → speak → done, then one click starts a new run.

### 1.2 Audio promises can stay pending forever, and errors freeze the UI
- **Where:** `src/audio.js`, in `speakJa`, `playMp3`, `playSequence` and `runShadowOnce`.
- **Problems:**
  - `utter.onerror` resolves as `cancelled: true` (`speakJa`, ~line 230). After that, `runShadowOnce` returns without ever sending `phase: 'done'`, and `playSequence` returns without calling `onDone`. The shadow bar sits on "Listen closely…" for good, or "■ Stop Listening" never resets. The no-speech path (`return { durationMs: 1400, cancelled: true }`) causes the same thing.
  - `stopCurrentMp3()` sets `onended`/`onerror` to `null` without resolving `playMp3`'s promise, so it never settles. For example, the `.then()` in `playVibesLine` (`main.js:410`) never runs after a stop.
  - `fallbackTimer` holds both the utterance safety timeout (~line 233) and the gap between lines in `playSequence` (~line 270). `stopAudio()` clears the gap timer, so that `await` never resolves.
- **Fix:**
  - Every wait in `audio.js` must settle when stopped. Keep the resolver next to each timer or element, and have `stopAudio()` call it.
  - Use separate `pauseTimer` and `speechTimer` variables.
  - Return `{ cancelled, error }` so callers can tell the user stopping it apart from a failure.
  - On an error that isn't a cancel, `runShadowOnce` should still run the speak phase. The user can shadow from the text. `playSequence` should still call `onDone`, or a new `onError`.
- **Done when:** with speech forced to fail (for example, stub `speechSynthesis.speak` to throw), no button or bar stays in a "playing" state.

### 1.3 Edited lines keep playing the old audio
- **Where:** `queue()` in `tools/gen_audio.py:66-71`. Scene paths are `{sid}/line-{idx}.mp3` and `{sid}/turn-{idx}-{rid}.mp3`.
- **Problem:** a scene file is named by its position, not its text, and gets regenerated only when it's missing. If you edit a line's text, or reorder lines or turns, the old MP3 keeps playing for the new text with no error. `CLAUDE.md` says to "regenerate audio for new/changed lines" with `gen_audio.py`, but without `--force` changed lines are skipped. Files for deleted scenes or lines are never removed either.
- **Fix:** add a content hash to the filename, as `phrases/` already does: `{sid}/line-{idx}-{short_hash(text + voice + pitch)}.mp3`. Alternatively, store the hash in the manifest and regenerate on a mismatch. Then delete files the manifest no longer references, and have `validate.py` check that every manifest entry's hash matches the current text.
- **Done when:** after changing one line's text, `gen_audio.py` (no flags) regenerates exactly that file, and the validator fails if you skip that step.

### 1.4 iOS Safari may block MP3s after the first line (verify on an iPhone)
- **Where:** `playMp3` in `src/audio.js:129` creates a `new Audio(url)` for every clip.
- **Problem:** in `playSequence` and `runShadowOnce`, the clips after the first start after an `await`, outside the user's tap. WebKit can reject `play()` there for a brand-new media element. If it does, `.catch` falls back to `speechSynthesis`, and the voice switches partway through the scene.
- **Fix:** create **one** `HTMLAudioElement` up front, unlock it on the first tap, then swap its `src` for each clip.
- **Done when:** on an iPhone, "Listen by Vibes (Full Scene)" plays every line in the neural voice.

### 1.5 Coming back to the tab shows stale "playing" UI
- **Where:** the `visibilitychange` listener in `src/main.js:594-596`.
- **Problem:** it calls `clearPlaybackState()` but never `render()`. When you come back, the screen still shows Stop buttons, highlighted lines and shadow bars.
- **Fix:** call `render()` after clearing. (Whether playback should stop when the screen locks is a separate design question; see 3.4.)

### 1.6 Cmd+F / Ctrl+F toggles furigana
- **Where:** the `keydown` listener in `src/main.js:587`.
- **Fix:** `if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;` before handling `f`. Escape also ignores single-line playback (`playingLineIdx` with `!isPlayingFull`), so add that to its stop condition.

### 1.7 Reply cards can't be selected with the keyboard
- **Where:** `<div class="reply-card" data-act="pickReply">` in `src/views/speak.js:183`.
- **Problem:** it's a clickable `div` with no `tabindex` or role. It can't be a `<button>` because it contains token buttons.
- **Fix:** add a small explicit selector inside `.reply-head`: a `<button role="radio" aria-checked>`, with the list as a `role="radiogroup"`. Clicking the card can still select it. The `event.target.closest('button')` guard in `pickReply` never triggers (delegation already resolves to the inner button) and can be removed.

### 1.8 Every render throws away keyboard focus
- **Where:** `render()` in `src/main.js:170` replaces `mainEl.innerHTML` on every action, including every line change during playback.
- **Problem:** focus drops back to `<body>` after each click. That breaks keyboard use, and it will collide with the Phase 2 keyboard shortcuts.
- **Fix (small, no library needed):** before rendering, save the focused element's `data-act` plus its identifying `data-*` value (`idx`, `id`, `val`, `tok-key`, `reply-id`). After rendering, query for the matching element and focus it with `{ preventScroll: true }`.

---

## P2 — Structure and tooling

### 2.1 The audio key format is defined in two languages
- `"{sceneId}:line:{idx}"`, `"{sceneId}:turn:{idx}:prompt"`, `"{sceneId}:turn:{idx}:{replyId}"` and `"text:{plain}"` are typed out by hand in `src/main.js` (~410, 473, 504, 520), in `getVibesAudioItems` in `src/views/vibes.js:217`, and in `tools/gen_audio.py` (77, 85, 91, 99).
- **Fix:** put a single `audioKeys` helper in `src/audio.js` (`lineKey(scene, idx)`, `promptKey(...)`, `replyKey(...)`) and use only that in JS. Document the format in `CLAUDE.md` as the contract `gen_audio.py` must follow.

### 2.2 Replace the hand-written JS-to-JSON parser
- **Where:** `parse_js_array` in `tools/validate.py:74`. `gen_audio.py` now depends on it too.
- **Problem:** the key-quoting regex runs over string contents too. A test with `nuance: 'Polite, casual: both work'` crashes it with `JSONDecodeError`. A trailing `// comment` on a code line breaks it the same way.
- **Fix:** store scenes as `data/vibes-scenes.json` and `data/speak-scenes.json`. Load them in `data/index.js` with top-level `await fetch(...)`. That works everywhere ES modules do, so I'd use it over JSON import attributes. Then both Python tools just call `json.loads`. Move the header comments from the current data files into the `CLAUDE.md` schema section (2.6).

### 2.3 Validator gaps
Add these checks to `tools/validate.py`:
- reply `id`s unique within each scene
- `category` is one of `CATEGORIES` (`vtuber`, `manga`, `japan`)
- each Speak turn has **at least 2 replies** (the plan says 2–3). `speak-manga-shop` turn 3 currently has only 1 (`mg-3a`), so there's nothing to compare.
- **overlapping breakdowns:** `renderJp` (`src/jp.js:51`) places the longest surfaces first and silently skips any that overlap. Reproduce that logic in Python and fail on any breakdown that would never get a tap target. There are none today.
- **audio manifest freshness** (see 1.3): every scene key exists, every path exists, and every hash matches.

### 2.4 Duplicated view markup → `src/views/components.js`
- `renderBreakdownDrawer` (`vibes.js:4`) and `renderBreakdownCard` (`speak.js:4`) are identical.
- The shadow bar markup appears in three places, and the copies have drifted. `updateShadowDom` (`main.js:211`) overwrites Speak's "✓ Smooth! Ready for the next turn." with the Vibes wording. Make one `shadowBar(shadow, { doneText })` and one label function used by both the views and `updateShadowDom`.
- The `player-top` controls (Back / furigana / speed) are duplicated in `vibes.js` and `speak.js`.
- `catClass` is defined in both `home.js` and `scenes.js`, while `vibes.js`/`speak.js` build `cat-${category}` inline.
- `speak.js` pastes the ruby-strip regex inline three times (lines ~59, 60, 110). Import `toPlain` from `jp.js` instead.

### 2.5 Split up `main.js` (~600 lines)
It currently holds the router, the UI state object and a switch with about 35 cases. Mic Check and the Vault warm-up will push it further. Suggested layout:
- `src/router.js`: hash parsing and `navigate`/`openScene`. Also fix the double render: `navigate()` renders and sets the hash, then `hashchange` → `syncFromHash` renders again.
- `src/ui.js`: the `ui` object plus `initSceneState`/`clearPlaybackState`
- each view exports `actions = { playFullVibes(ctx, el, event) { … } }`, and `main.js` merges the maps for its single delegated listener.
- swap the `togglePrefs` `setTimeout` workaround for the `<details>` `toggle` event.

### 2.6 Dead code and docs
- Remove `subscribe` and `listeners` (`state.js:18`, `state.js:94`); they're never used.
- Every vibes scene has `speedPreset`, but nothing reads it. Remove it or implement it, and document whichever you choose.
- **`CLAUDE.md` needs a scene schema section.** The plan asks for the data format to be documented, and both agents need it. List the required fields per mode (`lines[]` vs `turns[].replies[]`), the reply fields (`id`, `style`, `tone`, `jp`, `en`, `nuance`, `breakdown`), the breakdown fields, the allowed categories and the audio key contract (2.1). Also correct "Stateless render functions": the views read `getState()` directly.
- Fix the `.venv` / `edge-tts` setup steps in the README so `gen_audio.py` can be run from a fresh clone.

---

## P3 — Design questions (confirm with the user before changing)

3.1 **Home is busier than "one clear action".** It has the main card, three mood cards (which repeat the Scenes tab), a Vault preview and the preferences drawer. Suggestion: move preferences behind a gear icon, since the player already has furigana and speed, and consider dropping the mood grid.

3.2 **"✓ Played" / "Replay" on every scene card** will make the library feel like a checklist as it grows. That's borderline for the zero-guilt rule; fine at 9 scenes.

3.3 **"Today's 2-min scene"** isn't tied to the date. It's the first unplayed scene in a fixed order. `pickTodaysScene` (`state.js:153`) now ranks `japan` → `manga` → `vtuber`, so VTuber scenes only come up after every Japan and manga scene is played. "Different vibe" (`ui.todayOverrideId`) resets when the page reloads.

3.4 **Playback stops whenever the page is hidden** (screen lock, app switch). That rules out hands-free Audio Shuffle with the phone in a pocket. It needs a decision: keep stopping, or allow Vault/scene playback to continue in the background (with Media Session metadata).

3.5 **Not installable or usable offline yet.** `manifest.json` has no icons, there's no service worker, and fonts come from Google Fonts. With about 3.6 MB of MP3s, a service worker could cache the app shell and lazily cache audio, which makes it usable on trains in Japan. Planned for Phase 2. Mic Check will also need HTTPS (`getUserMedia`).

3.6 Minor: the plan says speeds 0.8 / 1.0 / 1.15, the code uses 0.85.
