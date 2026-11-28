"""Shared audio-key contract, speaker voice table, and markup helpers for tools/."""

import hashlib
import re

KANJI_RE = re.compile(r'[\u3400-\u4dbf\u4e00-\u9fff々]')
RUBY_RE = re.compile(r'\{([^|{}]+)\|([^|{}]+)\}')
SMALL_MORA_KANA = set('ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ')

MORA_TEST_TABLE: list[tuple[str, int]] = [
    ('きょう', 2),
    ('がっこう', 4),
    ('ラーメン', 4),
    ('しゅっぱつ', 4),
    ('ヴァイオリン', 5),
]


def split_morae(reading: str) -> list[str]:
    """Split a kana string into morae. Must match src/vocab.js splitMorae() identically."""
    morae: list[str] = []
    for ch in reading:
        if ch in SMALL_MORA_KANA and morae:
            morae[-1] += ch
        else:
            morae.append(ch)
    return morae


def count_morae(reading: str) -> int:
    return len(split_morae(reading))


def katakana_to_hiragana(text: str) -> str:
    out: list[str] = []
    for ch in text:
        code = ord(ch)
        if 0x30A1 <= code <= 0x30F6:
            out.append(chr(code - 0x60))
        elif ch == 'ヴ':
            out.append('う')
        else:
            out.append(ch)
    return ''.join(out)

ALLOWED_CATEGORIES = {'japan', 'watches', 'core'}

# Speaker -> (edge-tts voice, pitch adjustment)
SPEAKER_VOICES = {
    'Kenji': ('ja-JP-KeitaNeural', '+0Hz'),
    'Yuki': ('ja-JP-NanamiNeural', '+2Hz'),
    'Mika': ('ja-JP-NanamiNeural', '+5Hz'),
    'Sora': ('ja-JP-NanamiNeural', '-4Hz'),
    'Takumi': ('ja-JP-KeitaNeural', '+3Hz'),
    'Haruto': ('ja-JP-KeitaNeural', '-5Hz'),
    'Counter Regular': ('ja-JP-KeitaNeural', '-4Hz'),
    'Person in Line': ('ja-JP-KeitaNeural', '-4Hz'),
    'Boutique Staff': ('ja-JP-NanamiNeural', '+0Hz'),
    'Watch Collector': ('ja-JP-KeitaNeural', '-2Hz'),
    'Watch Friend': ('ja-JP-KeitaNeural', '+3Hz'),
    'Vintage Dealer': ('ja-JP-KeitaNeural', '-4Hz'),
    'Barista': ('ja-JP-KeitaNeural', '+2Hz'),
    'Shop Staff': ('ja-JP-NanamiNeural', '+0Hz'),
    'Hotel Staff': ('ja-JP-NanamiNeural', '+0Hz'),
    'Station Staff': ('ja-JP-NanamiNeural', '-2Hz'),
    'Pharmacy Staff': ('ja-JP-NanamiNeural', '+2Hz'),
    'Server': ('ja-JP-KeitaNeural', '+2Hz'),
    '__reply__': ('ja-JP-KeitaNeural', '+2Hz'),
    '__phrase__': ('ja-JP-NanamiNeural', '+0Hz'),
}

TEST_SAMPLE_TEXT = 'めっちゃ自然な日本語、ペラペラになろう！'


def strip_ruby(text: str) -> str:
    return RUBY_RE.sub(r'\1', text)


def voice_for(speaker_key: str) -> tuple[str, str]:
    return SPEAKER_VOICES.get(speaker_key, ('ja-JP-NanamiNeural', '+0Hz'))


def content_hash(text: str, voice: str, pitch: str) -> str:
    payload = f'{voice}|{pitch}|{text}'.encode('utf-8')
    return hashlib.sha1(payload).hexdigest()[:10]


def expected_audio_entries(vibes: list, speak: list) -> list[tuple[str, str, str, str, str]]:
    """Return list of (manifest_key, plain_text, voice, pitch, rel_path_under_audio)."""
    entries: list[tuple[str, str, str, str, str]] = []
    phrase_texts: set[str] = set()

    def add(key: str, text: str, speaker_key: str, rel_prefix: str) -> None:
        voice, pitch = voice_for(speaker_key)
        h = content_hash(text, voice, pitch)
        rel_path = f'{rel_prefix}-{h}.mp3' if rel_prefix else f'phrases/{h}.mp3'
        entries.append((key, text, voice, pitch, rel_path))

    for scene in vibes:
        sid = scene['id']
        for idx, line in enumerate(scene['lines']):
            plain = strip_ruby(line['jp'])
            add(f'{sid}:line:{idx}', plain, line.get('speaker', ''), f'{sid}/line-{idx}')
            for bd in line.get('breakdown', []):
                phrase_texts.add(bd['surface'])

    for scene in speak:
        sid = scene['id']
        for idx, turn in enumerate(scene['turns']):
            pplain = strip_ruby(turn['promptJp'])
            add(f'{sid}:turn:{idx}:prompt', pplain, turn.get('speaker', ''), f'{sid}/turn-{idx}-prompt')
            for bd in turn.get('promptBreakdown', []):
                phrase_texts.add(bd['surface'])
            for rep in turn['replies']:
                rplain = strip_ruby(rep['jp'])
                rid = rep['id']
                add(f'{sid}:turn:{idx}:{rid}', rplain, '__reply__', f'{sid}/turn-{idx}-{rid}')
                phrase_texts.add(rplain)
                for bd in rep.get('breakdown', []):
                    phrase_texts.add(bd['surface'])

    phrase_texts.add(TEST_SAMPLE_TEXT)
    for text in sorted(phrase_texts):
        add(f'text:{text}', text, '__phrase__', '')

    return entries
