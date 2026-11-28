#!/usr/bin/env python3
"""Build data/vocab.json (Core 1000 spoken Japanese words with UniDic Tokyo pitch accents).

Run from .venv:
  .venv/bin/python tools/build_vocab.py

Sources (see data/VOCAB_SOURCES.md):
- Frequency ranks: wordfreq.get_frequency_dict('ja') (CC BY-SA 4.0)
- Pitch accents: UniDic via fugashi + unidic-lite (BSD)
- Manual fixes / minimal pairs: data/vocab-overrides.json (applied last, never overwritten)
"""

import json
import re
import sys
from pathlib import Path

import fugashi
from wordfreq import get_frequency_dict

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import count_morae, katakana_to_hiragana  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT_PATH = ROOT / 'data' / 'vocab.json'
OVERRIDES_PATH = ROOT / 'data' / 'vocab-overrides.json'

TARGET_COUNT = 1000

HIRAGANA_RE = re.compile(r'^[\u3041-\u3096ー]+$')
JP_CHAR_RE = re.compile(r'[\u3040-\u30ff\u4e00-\u9fff]')

POS_MAP = {
    '名詞': 'noun',
    '動詞': 'verb',
    '形容詞': 'i-adj',
    '形状詞': 'na-adj',
    '副詞': 'adverb',
    '代名詞': 'pronoun',
    '感動詞': 'interjection',
    '接続詞': 'conjunction',
    '連体詞': 'prenominal',
}

SKIP_POS1 = {'助詞', '助動詞', '補助記号', '記号', '空白', '接尾辞', '接頭辞'}
SKIP_POS2 = {'固有名詞', '数詞'}

# Pure-kana tokens in wordfreq that are actually particles/verb endings (not codfish 鱈 or 空)
SKIP_KANA_TOKENS = {
    'から', 'たら', 'なら', 'まし', 'ました', 'ます', 'です', 'だっ', 'なっ', 'なく',
    'れる', 'られ', 'せる', 'させ', 'てる', 'てい', 'ちゃ', 'じゃ', 'なあ', 'ねえ',
    'よね', 'って', 'けれど', 'けど', 'ので', 'のに', 'まで', 'より', 'ほど', 'しか',
    'だけ', 'ばかり', 'ながら', 'とか', 'など', 'つつ', 'さえ', 'こそ', 'でも', 'ても',
    'なり', 'たり', 'だり', 'んで', 'んだ', 'んです', 'だろ', 'でしょ', 'でしょう',
    'じゃな', 'ない', 'あっ', 'いっ', 'やっ', 'しよ', 'しれ', 'くれ', 'みよ', 'おき',
}

# Written-only, political/Wikipedia, archaic, or NSFW lemmas to skip for everyday spoken Japanese
SKIP_LEMMAS = {
    '株式会社', '政府', '大統領', '議員', '選挙', '政党', '内閣', '国会', '憲法', '条約',
    '法律', '裁判', '逮捕', '犯罪', '被害', '容疑', '訴訟', '軍事', '戦争', '陸軍', '海軍',
    '空軍', '兵器', '攻撃', '爆弾', '戦闘', '戦艦', '艦', '帝国', '王朝', '天皇', '首相',
    '大臣', '知事', '市長', '平成', '昭和', '大正', '明治', '世紀', '紀元', '年度', '株式',
    '証券', '資本', '投資', '経済', '産業', '貿易', '輸出', '輸入', '財政', '予算', '税制',
    '議会', '委員会', '委員', '協会', '機構', '機関', '団体', '組織', '連盟', '連合', '学会',
    '研究所', '研究院', '株式会社', '有限会社', '取締役', '社長', '会長', '役員', '執行',
    '実施', '施行', '制定', '改正', '廃止', '規定', '規約', '条項', '該当', '記載', '掲載',
    '参照', '引用', '注釈', '備考', '概要', '詳細', '一覧', '項目', '要素', '概念', '理論',
    '原則', '基準', '指針', '方針', '施策', '対策', '措置', '処置', '対応', '対処', '検討',
    '協議', '議論', '討論', '発表', '報道', '声明', '見解', '主張', '批判', '非難', '抗議',
    'エロ', 'セックス', 'おっぱい', 'アダルト', 'ポルノ', 'フェラ', 'マンコ', 'チンコ',
    'クソ', '糞', 'バカ', '馬鹿', 'アホ', '死ね', '殺す', '殺人', '自殺', '暴力', '薬物',
    '麻薬', '銃', '刀', '刃物', '血', '出血', '遺体', '死体', '葬儀', '墓',
    '氏', '君', '殿', '様', '等', '為', '於ける', '及び', '並びに', '若しくは', '但し',
    '即ち', '尚', '且つ', '或いは', '故に', '従う', '関する', '対する', '依る', '於く',
    '於いて', '以て', '就いて', '際する', '伴う', '基づく', '応じる', '関わる', '巡る',
    '至る', '及ぶ', '有する', '存する', '属する', '占める', '成る', '為す', '呈する',
    '要する', '期する', '達する', '生じる', '発する', '接する', '面する', '際', '旨',
    '件', '点', '面', '部', '課', '局', '庁', '省', '院', '会', '社', '校', '園', '館',
    '所', '場', '室', '区', '市', '県', '府', '都', '道', '町', '村', '郡', '国', '州',
    '番', '号', '第', '回', '度', '倍', '割', '分', '秒', '円', '個', '本', '枚', '台',
    '人', '名', '歳', '才', '年', '月', '日', '時', '週', '間', '中', '内', '外', '上',
    '下', '前', '後', '左', '右', '東', '西', '南', '北', '大', '小', '高', '低', '新',
    '旧', '全', '各', '毎', '約', '超', '非', '無', '不', '未', '再', '準', '副', '総',
    '主', '同', '別', '他', '諸', '某', '貴', '御', '当', '本', '該', '現', '元', '旧',
    '之', '其れ', '此れ', '彼れ', '何れ', '孰れ', '斯う', '然う', '嗚呼', '云う',
    'ミリ', 'センチ', 'キロ', 'グラム', 'リットル', 'パーセント', 'ドル', 'ユーロ',
    'ウェブ', 'サイト', 'ホームページ', 'ドメイン', 'サーバー', 'クリック', 'ダウンロード',
    'ログイン', 'パスワード', 'ユーザー', 'アカウント', 'プロフィール', 'ランキング',
}

# Re-allow essential 1-kanji real standalone nouns/words that were NOT meant to be excluded
KEEP_STANDALONE = {
    '人', '日', '年', '月', '時', '分', '秒', '円', '今', '前', '後', '上', '下', '中', '外',
    '左', '右', '北', '南', '東', '西', '国', '町', '村', '市', '県', '駅', '店', '家', '道',
    '車', '船', '海', '山', '川', '空', '雨', '雪', '風', '花', '木', '水', '火', '米', '肉',
    '魚', '酒', '茶', '服', '靴', '傘', '箱', '紙', '本', '絵', '歌', '曲', '音', '声', '色',
    '形', '味', '体', '頭', '顔', '目', '耳', '口', '手', '足', '心', '力', '夢', '愛', '恋',
    '親', '父', '母', '子', '男', '女', '妻', '夫', '犬', '猫', '鳥', '馬', '虫', '春', '夏',
    '秋', '冬', '朝', '昼', '夜', '晩', '週', '席', '皿', '器', '薬', '鍵', '窓', '壁', '床',
    '橋', '箸', '端', '星', '光', '影', '波', '島', '森', '林', '石', '金', '銀', '鉄', '線',
    '点', '丸', '角', '量', '数', '差', '倍', '割', '半', '全', '別', '逆', '訳', '謎', '嘘',
    '旅', '宿', '湯', '針', '革', '腕', '指', '首', '肩', '腰', '胸', '腹', '背', '肌', '髪',
    '歯', '喉', '息', '汗', '涙', '熱', '傷', '毒', '運', '縁', '恩', '礼', '罪', '罰', '罠',
    '鍵', '鎖', '網', '糸', '布', '綿', '絹', '毛', '羽', '皮', '骨', '脳', '血', '命',
}

# Learner-friendly display spellings for UniDic's archaic/formal kanji lemmas
FRIENDLY_SPELLING = {
    '為る': 'する',
    '有る': 'ある',
    '居る': 'いる',
    '成る': 'なる',
    '出来る': 'できる',
    '分かる': 'わかる',
    '一寸': 'ちょっと',
    '目茶': 'めっちゃ',
    '凄い': 'すごい',
    '美味しい': 'おいしい',
    '事': 'こと',
    '物': 'もの',
    '所': 'ところ',
    '為': 'ため',
    '此れ': 'これ',
    '其れ': 'それ',
    '彼れ': 'あれ',
    '此の': 'この',
    '其の': 'その',
    '彼の': 'あの',
    '何時': 'いつ',
    '何処': 'どこ',
    '如何': 'どう',
    '何故': 'なぜ',
    '沢山': 'たくさん',
    '大分': 'だいぶ',
    '丁度': 'ちょうど',
    '漸く': 'ようやく',
    '矢張り': 'やっぱり',
    '勿論': 'もちろん',
    '多分': 'たぶん',
    '殆ど': 'ほとんど',
    '色々': 'いろいろ',
    '綺麗': 'きれい',
    '好き': '好き',
    '嫌い': '嫌い',
    '有り難う': 'ありがとう',
    '御早う': 'おはよう',
    '御免': 'ごめん',
    '成る程': 'なるほど',
    '兎に角': 'とにかく',
    '折角': 'せっかく',
    '取敢えず': 'とりあえず',
    '徐々': 'じょじょ',
    '直ぐ': 'すぐ',
    '未だ': 'まだ',
    '最早': 'もう',
    '迚も': 'とても',
    '中々': 'なかなか',
    '偶に': 'たまに',
    '滅多': 'めった',
    '是非': 'ぜひ',
    '屹度': 'きっと',
    '流石': 'さすが',
    '詰まり': 'つまり',
    '然し': 'しかし',
    '夫れ': 'それ',
    '此処': 'ここ',
    '其処': 'そこ',
    '彼処': 'あそこ',
    '此方': 'こっち',
    '其方': 'そっち',
    '彼方': 'あっち',
    '何方': 'どっち',
    '何時も': 'いつも',
    '如何して': 'どうして',
    '御飯': 'ご飯',
    '御茶': 'お茶',
    '御金': 'お金',
    '御店': 'お店',
    '御風呂': 'お風呂',
    '御弁当': 'お弁当',
    '御願い': 'お願い',
    'まじ': 'マジ',
    'やばい': 'やばい',
    'だめ': 'ダメ',
    'ほしい': 'ほしい',
    '良い': 'いい',
    '無い': 'ない',
    '遣る': 'やる',
    '呉れる': 'くれる',
    '貰う': 'もらう',
    '上げる': 'あげる',
    '行く': '行く',
    '来る': '来る',
    '見る': '見る',
    '言う': '言う',
    '思う': '思う',
    '食べる': '食べる',
    '飲む': '飲む',
    '可愛い': '可愛い',
    '怖い': '怖い',
}

CASUAL_WORDS = {
    'マジ', 'やばい', 'めっちゃ', 'すごい', 'ちょっと', 'なんか', 'えっと', 'やっぱり',
    'こっち', 'そっち', 'あっち', 'どっち', 'ごめん', 'ダメ', 'やる', 'くれる', 'もらう',
    '俺', '僕', 'お前', 'あんた', 'みんな', 'ほんと', 'めちゃくちゃ', 'びっくり', 'ぎりぎり',
    'のんびり', 'ゆっくり', 'はっきり', 'すっきり', 'ぐっすり', 'うっかり', 'しっかり',
}

# Curated high-value spoken words & golden entries guaranteed to be included
CURATED_WORDS = [
    '箸', '橋', '端', '食べる', '思う', '言う', '見る', 'する', 'ある', '怖い',
    '可愛い', 'やばい', '時計', '大丈夫', '今日', '雨', 'ちょっと', 'めっちゃ', 'マジ',
    'すごい', 'なんか', 'えっと', 'ありがとう', 'おはよう', 'ごめん', 'なるほど',
    'やっぱり', 'せっかく', 'とりあえず', 'わかる', 'おいしい', 'きれい', 'ほしい',
    'いい', 'ない', 'やる', 'くれる', 'もらう', 'あげる', 'いく', 'くる', 'いる', 'なる',
    'できる', 'もちろん', 'たぶん', 'ほとんど', 'いろいろ', 'たくさん', 'ちょうど',
    'すぐ', 'まだ', 'もう', 'とても', 'なかなか', 'たまに', 'ぜひ', 'きっと', 'さすが',
    'びっくり', 'のんびり', 'ゆっくり', 'すっきり', 'しっかり', 'はっきり', 'わざわざ',
    'どんどん', 'だんだん', 'そろそろ', 'まだまだ', 'いろいろ', 'たまたま', 'ぎりぎり',
    'ラーメン', 'コーヒー', 'カフェ', 'コンビニ', 'スーパー', 'ホテル', 'バス', 'タクシー',
    'スマホ', 'カメラ', 'テレビ', 'アニメ', 'ゲーム', 'ライブ', 'スポーツ', 'ストレス',
    'サイズ', 'デザイン', 'シンプル', 'バランス', 'チャンス', 'ポイント', 'サービス',
    'おすすめ', 'お気に入り', '温泉', '居酒屋', '新幹線', '切符', '荷物', '予約', '注文',
    '会計', '現金', '割引', '免税', '試着', '文字盤', '保証書', '旅行', '散歩', '買い物',
]

# Simple deterministic hiragana -> romaji converter for clean kebab-case IDs
DIGRAPHS = {
    'きゃ': 'kya', 'きゅ': 'kyu', 'きょ': 'kyo',
    'しゃ': 'sha', 'しゅ': 'shu', 'しょ': 'sho',
    'ちゃ': 'cha', 'ちゅ': 'chu', 'ちょ': 'cho',
    'にゃ': 'nya', 'にゅ': 'nyu', 'にょ': 'nyo',
    'ひゃ': 'hya', 'ひゅ': 'hyu', 'ひょ': 'hyo',
    'みゃ': 'mya', 'みゅ': 'myu', 'みょ': 'myo',
    'りゃ': 'rya', 'りゅ': 'ryu', 'りょ': 'ryo',
    'ぎゃ': 'gya', 'ぎゅ': 'gyu', 'ぎょ': 'gyo',
    'じゃ': 'ja', 'じゅ': 'ju', 'じょ': 'jo',
    'びゃ': 'bya', 'びゅ': 'byu', 'びょ': 'byo',
    'ぴゃ': 'pya', 'ぴゅ': 'pyu', 'ぴょ': 'pyo',
    'ふぁ': 'fa', 'ふぃ': 'fi', 'ふぇ': 'fe', 'ふぉ': 'fo',
    'てぃ': 'ti', 'でぃ': 'di', 'うぃ': 'wi', 'うぇ': 'we', 'うぉ': 'wo',
    'ちぇ': 'che', 'しぇ': 'she', 'じぇ': 'je',
}
MONOGRAPHS = {
    'あ': 'a', 'い': 'i', 'う': 'u', 'え': 'e', 'お': 'o',
    'か': 'ka', 'き': 'ki', 'く': 'ku', 'け': 'ke', 'こ': 'ko',
    'さ': 'sa', 'し': 'shi', 'す': 'su', 'せ': 'se', 'そ': 'so',
    'た': 'ta', 'ち': 'chi', 'つ': 'tsu', 'て': 'te', 'と': 'to',
    'な': 'na', 'に': 'ni', 'ぬ': 'nu', 'ね': 'ne', 'の': 'no',
    'は': 'ha', 'ひ': 'hi', 'ふ': 'fu', 'へ': 'he', 'ほ': 'ho',
    'ま': 'ma', 'み': 'mi', 'む': 'mu', 'め': 'me', 'も': 'mo',
    'や': 'ya', 'ゆ': 'yu', 'よ': 'yo',
    'ら': 'ra', 'り': 'ri', 'る': 'ru', 'れ': 're', 'ろ': 'ro',
    'わ': 'wa', 'を': 'o', 'ん': 'n',
    'が': 'ga', 'ぎ': 'gi', 'ぐ': 'gu', 'げ': 'ge', 'ご': 'go',
    'ざ': 'za', 'じ': 'ji', 'ず': 'zu', 'ぜ': 'ze', 'ぞ': 'zo',
    'だ': 'da', 'ぢ': 'ji', 'づ': 'zu', 'で': 'de', 'ど': 'do',
    'ば': 'ba', 'び': 'bi', 'ぶ': 'bu', 'べ': 'be', 'ぼ': 'bo',
    'ぱ': 'pa', 'ぴ': 'pi', 'ぷ': 'pu', 'ぺ': 'pe', 'ぽ': 'po',
    'ぁ': 'a', 'ぃ': 'i', 'ぅ': 'u', 'ぇ': 'e', 'ぉ': 'o',
    'ゃ': 'ya', 'ゅ': 'yu', 'ょ': 'yo', 'ゎ': 'wa',
}


def to_romaji(hira: str) -> str:
    out: list[str] = []
    i = 0
    while i < len(hira):
        ch = hira[i]
        if ch == 'っ':
            nxt = hira[i + 1 : i + 3]
            rom = DIGRAPHS.get(nxt) or MONOGRAPHS.get(hira[i + 1 : i + 2], '')
            if rom:
                out.append(rom[0])
            i += 1
            continue
        if ch == 'ー':
            if out and out[-1]:
                out.append(out[-1][-1])
            i += 1
            continue
        pair = hira[i : i + 2]
        if pair in DIGRAPHS:
            out.append(DIGRAPHS[pair])
            i += 2
            continue
        out.append(MONOGRAPHS.get(ch, ''))
        i += 1
    slug = re.sub(r'[^a-z0-9]+', '-', ''.join(out).lower()).strip('-')
    return slug or 'word'


def parse_accent_types(atype_str: str, mora_count: int) -> list[int]:
    if not atype_str or atype_str == '*':
        return []
    vals: list[int] = []
    for part in str(atype_str).split(','):
        part = part.strip()
        if part.isdigit():
            n = int(part)
            if 0 <= n <= mora_count and n not in vals:
                vals.append(n)
    return vals


def lookup_unidic(tagger: fugashi.Tagger, word: str) -> dict | None:
    toks = list(tagger(word))
    if len(toks) != 1:
        return None
    t = toks[0]
    pos1 = t.feature.pos1 or ''
    pos2 = t.feature.pos2 or ''
    if pos1 in SKIP_POS1 or pos2 in SKIP_POS2:
        return None
    pos = POS_MAP.get(pos1)
    if not pos:
        return None
    lemma = (t.feature.lemma or word).split('-')[0]
    kana = t.feature.kana or t.feature.pron or ''
    if not kana or kana == '*':
        return None
    reading = katakana_to_hiragana(kana)
    if not HIRAGANA_RE.match(reading):
        return None
    mora_count = count_morae(reading)
    accents = parse_accent_types(t.feature.aType or '', mora_count)
    if not accents:
        return None
    return {
        'word': word,
        'reading': reading,
        'lemma': lemma,
        'pos': pos,
        'accent': accents,
        'accentSrc': 'unidic',
        'register': 'casual' if word in CASUAL_WORDS else 'neutral',
        'note': '',
    }


def main() -> int:
    tagger = fugashi.Tagger()
    freq_dict = get_frequency_dict('ja')

    overrides = json.loads(OVERRIDES_PATH.read_text(encoding='utf-8')) if OVERRIDES_PATH.exists() else {}
    override_by_lemma: dict[str, list[tuple[str, dict]]] = {}
    for oid, odata in overrides.items():
        override_by_lemma.setdefault(odata['lemma'], []).append((oid, odata))

    # 1. Group top ~12,000 wordfreq tokens by UniDic lemma
    top_tokens = sorted(freq_dict.items(), key=lambda kv: kv[1], reverse=True)[:12000]
    lemma_freq: dict[str, float] = {}
    lemma_best_surface: dict[str, tuple[str, float]] = {}
    lemma_info: dict[str, dict] = {}

    for token, freq in top_tokens:
        if not JP_CHAR_RE.search(token):
            continue
        if token in SKIP_KANA_TOKENS:
            continue
        if len(token) == 1 and re.match(r'^[\u3040-\u30ff]$', token):
            continue
        toks = list(tagger(token))
        if len(toks) != 1:
            continue
        t = toks[0]
        pos1 = t.feature.pos1 or ''
        pos2 = t.feature.pos2 or ''
        if pos1 in SKIP_POS1 or pos2 in SKIP_POS2:
            continue
        if pos1 not in POS_MAP:
            continue
        lemma = (t.feature.lemma or token).split('-')[0]
        if lemma in SKIP_LEMMAS and lemma not in KEEP_STANDALONE:
            continue
        if len(lemma) == 1 and re.match(r'^[\u3040-\u30ff]$', lemma):
            continue

        lemma_freq[lemma] = lemma_freq.get(lemma, 0.0) + freq
        prev_best = lemma_best_surface.get(lemma)
        if prev_best is None or freq > prev_best[1]:
            lemma_best_surface[lemma] = (token, freq)

    # 2. Build ranked list from frequency-grouped lemmas
    entries: list[dict] = []
    used_lemmas: set[str] = set()
    used_ids: set[str] = set()
    used_override_ids: set[str] = set()

    def make_unique_id(preferred: str) -> str:
        if preferred not in used_ids:
            used_ids.add(preferred)
            return preferred
        n = 2
        while f'{preferred}-{n}' in used_ids:
            n += 1
        uid = f'{preferred}-{n}'
        used_ids.add(uid)
        return uid

    def add_override(oid: str, odata: dict, origin: str = 'frequency') -> None:
        if oid in used_override_ids:
            return
        used_override_ids.add(oid)
        used_ids.add(oid)
        used_lemmas.add(odata['lemma'])
        entry = {
            'id': oid,
            'word': odata['word'],
            'reading': odata['reading'],
            'lemma': odata['lemma'],
            'pos': odata['pos'],
            'rank': 0,
            'accent': list(odata['accent']),
            'accentSrc': odata.get('accentSrc', 'manual'),
            'register': odata.get('register', 'neutral'),
            'note': odata.get('note', ''),
        }
        if origin == 'curated':
            entry['origin'] = 'curated'
        entries.append(entry)

    # First pass: frequency-ranked lemmas (reserve space for curated additions & overrides)
    curated_reserve = 70
    freq_limit = TARGET_COUNT - curated_reserve

    for lemma, _score in sorted(lemma_freq.items(), key=lambda kv: kv[1], reverse=True):
        if len(entries) >= freq_limit:
            break
        if lemma in used_lemmas:
            continue
        if lemma in override_by_lemma:
            for oid, odata in override_by_lemma[lemma]:
                add_override(oid, odata, origin='frequency')
            continue

        display_word = FRIENDLY_SPELLING.get(lemma, lemma)
        info = lookup_unidic(tagger, display_word)
        if not info or info['lemma'] != lemma:
            info = lookup_unidic(tagger, lemma)
            if info:
                info['word'] = display_word
        if not info:
            continue

        # Ensure reading matches friendly spelling for common hiragana words like いい/いう
        if display_word == 'いい':
            info['reading'] = 'いい'
            info['accent'] = [1]

        used_lemmas.add(lemma)
        eid = make_unique_id(to_romaji(info['reading']))
        entries.append({
            'id': eid,
            **info,
            'rank': 0,
        })

    # Second pass: ensure all overrides are included
    for oid, odata in overrides.items():
        if oid not in used_override_ids:
            add_override(oid, odata, origin='curated')

    # Third pass: add curated high-value spoken words not yet present
    for w in CURATED_WORDS:
        if len(entries) >= TARGET_COUNT:
            break
        info = lookup_unidic(tagger, w)
        if not info:
            continue
        if info['lemma'] in used_lemmas:
            continue
        used_lemmas.add(info['lemma'])
        display_word = FRIENDLY_SPELLING.get(info['lemma'], w)
        info['word'] = display_word
        eid = make_unique_id(to_romaji(info['reading']))
        entries.append({
            'id': eid,
            **info,
            'rank': 0,
            'origin': 'curated',
        })

    # Fourth pass: top off to exactly TARGET_COUNT from remaining frequency lemmas
    for lemma, _score in sorted(lemma_freq.items(), key=lambda kv: kv[1], reverse=True):
        if len(entries) >= TARGET_COUNT:
            break
        if lemma in used_lemmas:
            continue
        display_word = FRIENDLY_SPELLING.get(lemma, lemma)
        info = lookup_unidic(tagger, display_word)
        if not info or info['lemma'] != lemma:
            info = lookup_unidic(tagger, lemma)
            if info:
                info['word'] = display_word
        if not info:
            continue
        used_lemmas.add(lemma)
        eid = make_unique_id(to_romaji(info['reading']))
        entries.append({
            'id': eid,
            **info,
            'rank': 0,
        })

    # Assign unique sequential ranks 1..N (frequency-ranked first, curated after)
    freq_entries = [e for e in entries if e.get('origin') != 'curated']
    curated_entries = [e for e in entries if e.get('origin') == 'curated']
    final = (freq_entries + curated_entries)[:TARGET_COUNT]
    for idx, e in enumerate(final, start=1):
        e['rank'] = idx

    OUT_PATH.write_text(json.dumps(final, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'Wrote {OUT_PATH.relative_to(ROOT)} ({len(final)} entries: {len(freq_entries)} frequency + {len(final) - len(freq_entries)} curated).')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
