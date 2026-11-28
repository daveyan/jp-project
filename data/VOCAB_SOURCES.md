# Core 1000 Vocabulary & Pitch Accent Data Sources

`data/vocab.json` in this repository is licensed under **CC BY-SA 4.0** because its frequency rankings derive from `wordfreq`.

## Attributions
- **Frequency rankings:** Derived from [wordfreq](https://github.com/rspeer/wordfreq) by Robyn Speer, which aggregates Exquisite Corpus, SUBTLEX, OpenSubtitles, Wikipedia, and web corpora, licensed under **CC BY-SA 4.0**.
- **Pitch accent types (Tokyo standard 高低アクセント):** Derived from **UniDic** (via `unidic-lite` / `fugashi`), developed by the National Institute for Japanese Language and Linguistics (NINJAL), distributed under the **3-clause BSD License**.
- **Manual entries & overrides (`data/vocab-overrides.json`):** Curated Tokyo-standard dictionary-form accents for common spoken words, fillers, and minimal pairs (`箸` / `橋` / `端`).

## Scope & Caveats
- All pitch accent values represent **Tokyo standard (東京式) dictionary-form** accent types (`0` 平板 heiban, `1` 頭高 atamadaka, `1 < n < M` 中高 nakadaka, `n = M` 尾高 odaka).
- When shown for conjugated phrases inside scenes, the diagram represents the underlying dictionary form and is explicitly labeled `dictionary form`.
