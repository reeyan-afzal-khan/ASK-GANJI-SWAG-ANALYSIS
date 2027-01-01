"""Scores the hand-typed clips: word error rate of the transcript, and the ratings of its English translation.

    python transcript_accuracy.py [folder]

Reads 1-transcribe.xlsx and 2-rate-translation.xlsx from transcript-check/ (empty rows are skipped, so partly filled is
fine) and writes results/transcript_accuracy.json. Roman Urdu has no standard spelling, so the error rate is given twice:
with every difference counted, and without differences that are only spelling or spacing. A rule settles the clear cases.
Pairs of words it cannot settle go to 3-same-word.xlsx for a person to answer yes or no; then run this again. That sheet
also lists what the rule decided, and an answer there overrules it.

Left out on both sides: case, punctuation, sounds (uh, um, [laughter]) and unfinished words (th-). Short forms are written
out (don't = do not), and letters said one by one make one word (I G C S E = IGCSE). [?] marks speech the typist could not
make out: neither it nor up to three machine words there are counted.

Where a clip was typed from and to does not matter: the typed words are matched with the stretch of the transcript they fit
best, from a minute before the clip to a minute after it. Typing that goes further is flagged. The recogniser sometimes wrote an English translation of Urdu
speech. Those words count as errors, and the script also reports how many there are and the error rate without them.
"""
import collections, difflib, functools, itertools, json, re, sys, unicodedata
from pathlib import Path
import numpy as np
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

HERE = Path(__file__).resolve().parent; ROOT = HERE.parents[1]; HOME = HERE.parent / 'transcript-check'
UNCLEAR = '[?]'; RESAMPLES = 10000; ENOUGH = 10     # fewer clips than this give no range
MARGIN = 25                                         # machine words kept on each side of the best match

# ---- words
FILLERS = set('uh uhh uhm um umm er erm hm hmm hmmm mm mmm mhm ah ahh aah'.split())
ENDINGS = {"n't": 'not', "'re": 'are', "'ve": 'have', "'ll": 'will', "'m": 'am', "'d": 'would', "'s": 'is'}
WRITTEN_OUT = {k: v.split() for k, v in (pair.split('=') for pair in """can't=can not|cannot=can not|cant=can not|won't=will not|dont=do not|didnt=did not|doesnt=does not|isnt=is not|wasnt=was not|
arent=are not|werent=were not|havent=have not|hasnt=has not|hadnt=had not|couldnt=could not|shouldnt=should not|wouldnt=would not|im=i am|ive=i have|youre=you are|theyre=they are|thats=that is|whats=what is|its=it is|
gonna=going to|wanna=want to|gotta=got to|kinda=kind of|cuz=because|coz=because|'cause=because|ok=okay|alright=all right|etc=et cetera|colour=color|favour=favor|behaviour=behavior|honour=honor|centre=center|
realise=realize|recognise=recognize|organise=organize|apologise=apologize|programme=program|mum=mom|grey=gray|travelling=traveling|cancelled=canceled""".replace('\n', '').split('|'))}
ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split()
TENS = 'x x twenty thirty forty fifty sixty seventy eighty ninety'.split()

def number(n):
    if n < 20: return ONES[n]
    if n < 100: return TENS[n // 10] + (' ' + ONES[n % 10] if n % 10 else '')
    for size, name in ((10 ** 9, 'billion'), (10 ** 6, 'million'), (1000, 'thousand'), (100, 'hundred')):
        if n >= size: return f'{number(n // size)} {name}' + (' ' + number(n % size) if n % size else '')

def letters(m):
    """I G C S E = IGCSE. The O of "O levels" and a repeated I stay words of their own."""
    run = re.findall('[a-z]', m[0]); last = ' ' + run.pop() if run[-1] in 'ao' and re.match(r'[\s.-]*levels?\b', m.string[m.end():]) else ''
    return m[0] if set(run) <= {'a', 'i'} else ''.join(run) + last

def words(text):
    """The words of a text as they are compared."""
    text = unicodedata.normalize('NFKC', str(text or '')).lower().replace('\u2019', "'").replace('\u2018', "'").replace('`', "'")
    text = re.sub(r'[\[(]\s*(?:\?+|unclear|inaudible)\s*[\])]', ' \x00 ', text)
    text = re.sub(r'\[[^\]]*\]', ' ', text)
    text = re.sub(r"(?<![\w'])[^\W\d_][\w']*-(?=[\s,.;:?!]|$)", ' ', text)
    text = re.sub(r"(?<![\w'])[a-z](?:[ .-]{1,2}[a-z])+(?![\w'])", letters, text)
    text = re.sub(r'\d[\d,]*', lambda m: f" {number(int(m[0].replace(',', '')))} ", text); out = []
    for w in re.findall(r"\x00|'?[^\W\d_]+(?:'[^\W\d_]+)*", text):
        if w == '\x00': out.append(UNCLEAR); continue
        if w in WRITTEN_OUT: out += WRITTEN_OUT[w]; continue
        w = w.strip("'"); tail = next((e for e in ENDINGS if w.endswith(e) and len(w) > len(e)), None)
        if tail: out += [w[:-len(tail)], ENDINGS[tail]]
        elif w not in FILLERS: out += WRITTEN_OUT.get(w, [w])
    return out

# ---- one word, two spellings
GROUPS = {w: f'={g.split()[0]}' for g in """to toh tou tu tau|woh wo voh vo|yeh ye yah|mein main mai mei me men mn|nahi nahin nahe nahee nai nhi nahii nhin|ke kay k ky|hai he hay hy h hae|hain hen hein hayn hn|
hoon hun hon hoo hu houn|aur or aor our nd|kyun kyu kyon kiun kyoon kiyun kiyu kun q|kya kia kiya keya|bohat bohot bahut bahot boht bht buhat bohut|the thay thhe thy|bhi bi bhe b|bhai bhaii bhae bhaee|phir fir phr pher|
raha rha|rahe rhe rahay|rahi rhi|kuch kch kuchh|yahan yaha yahaan yhan|wahan waha wahaan whan|kahan kaha kahaan khan|haan han haa ha|jaye jae jaey jaaye jai|aaye aye aae aey aay|aaya aya|aayi ayi aai ayee|
gaya gya geya|gaye gae gaey gye gay|gayi gai gyi gaee gaie|hua huwa hwa hoa|hue huay huwe huye hoye huey|hui huwi hoi huyi|liye liay liey lye lie|diye diay diey|kiye kiay kiey|chahiye chahye chaiye chahiay chahie chaye chahiyay|
kyunke kyunki kyunkay kiunke kiunkay kiunki kyonke kyonki|waghaira waghera wagera wagaira wagherah vaghera|ek aik eik ik|pehle pehlay phele pahle pehly|achha acha accha achaa|achhi achi acchi|achhe ache acche achay|
baray baare bare|yaani yani yanee|zyada ziada zyda ziyada zada|matlab mtlb|abhi abi|kabhi kabi|sirf srf|nah na naa|lekin lkn|mujhe mujhy muje mjhe|tujhe tujhy tuje|unhein unhen unhe unhay|inhein inhen inhe inhay|
hamein humein humen hamen hume hamain|yehi yahi yehee|wohi wahi wohee vohi|sahi sahih saheeh|bachche bache bachay bachy|allah alla|are aray arey arre arrey|okay k okey""".replace('\n', '').split('|') for w in g.split()}

@functools.lru_cache(None)
def sound(w):
    """Folds the usual ways of spelling one Urdu word: shaadi/shadi, karein/karen, theek/thik, waqt/vakt, hamare/hamary."""
    w = re.sub(r'^u(?=s|n$|nh|tn|dh)', 'i', w)          # Urdu script writes is/us, in/un, itna/utna and idhar/udhar alike
    for a, b in (('cch', 'ch'), ('chch', 'ch'), ('chh', 'ch'), ('tion', 'shan'), ('ck', 'k'), ('x', 'ks'), ('ph', 'f'), ('q', 'k'), ('w', 'v')): w = w.replace(a, b)
    w = re.sub('c(?=[eiy])', 's', w); w = re.sub('c(?!h)', 'k', w)
    w = re.sub(r'(?<=[^aeiou])y$', 'e', w); w = re.sub(r'aa+', 'a', w); w = re.sub(r'(?<=.)(?:ay|ai|ei|ey|ae)(?![aeiou])', 'e', w)
    w = re.sub(r'ee+|(?<=.)y', 'i', w); w = re.sub(r'oo+|ou', 'u', w); w = re.sub(r'(^|(?<=[aeiou]))gh(?=[aei]$)', 'g', w)        # ho gha = hoga
    return re.sub(r'(.)\1+', r'\1', w)

@functools.lru_cache(None)
def shape(w):
    """Consonants, first vowel if the word starts with one, and last vowel with a closing n: what a respelling keeps."""
    s = sound(w); return re.sub('[aeiou]', '', s), s[0] if s[0] in 'aeiou' else '', re.search(r'[aeiou]?n?$', s)[0]

NASAL = {sound(w) for w in 'hain mein dein lein doon loon hoon haan maan jahan kahan yahan wahan'.split()}

@functools.lru_cache(None)
def open_end(w):
    """The sound without a nasal n, which Roman Urdu often drops: dosto(n), larkiya(n), hai(n), karu(n)ga. None if the n is a consonant (din, jaan)."""
    s = sound(w)
    if s in NASAL or re.search(r'[aeiou][^aeiou]*(?:[eiou]|ia)n$', s): return s[:-1]
    out = re.sub(r'(?<=u)n(?=g[ai]$)|(?<=e)n(?=g[ei]$)', '', s); return out if out != s else None

def close(t, m):
    """Two real words that an informal spelling can still turn into each other: mari/meri, hai/hain, saat/saath, kaytay/kehte."""
    flat = lambda w: re.sub(r'(.)\1+', r'\1', re.sub(r'(?<![cs])h', '', sound(w))); n = open_end(m)
    return shape(t) == shape(m) or sound(t) == n or flat(t) == flat(m) or bool(n) and shape(t) == shape(n)

class Judge:
    """Says whether two spellings are one word: 'yes', 'no', or 'ask' when a person has to decide."""
    def __init__(self, english, spelled, decided):
        self.english, self.known, self.decided = english, spelled, decided; self.plain = english - spelled; self.memo = {}
        self.sounds = {GROUPS.get(w, sound(w)) for w in spelled}
    def same(self, typed, machine):
        key = (typed, machine)
        if key not in self.memo: self.memo[key] = self(typed, machine, alike=False) == 'yes'
        return self.memo[key]
    def joined(self, typed, machine):
        """The verdict on one word against two or three: hoga = ho ga, kaskta = kar sakta. 'no' if their lengths are far apart, or
        if one of the two or three is that word already, because then the others are extra: perspective aye, perspective."""
        key = (typed, machine, 'joined')
        if key not in self.memo:
            one, more = sorted((typed, machine), key=lambda w: w.count(' ')); t, m = typed.replace(' ', ''), machine.replace(' ', ''); a, b = sorted((len(typed), len(machine)))
            extra = any(self.same(*((w, one) if more == typed else (one, w))) for w in more.split())
            verdict = self.decided.get((typed, machine)) or ('no' if extra or a < .55 * b else self(typed, machine))
            self.memo[key] = 'no' if verdict == 'ask' and not close(t, m) and difflib.SequenceMatcher(None, t, m).ratio() < .75 else verdict
        return self.memo[key]
    def __call__(self, typed, machine, alike=True):
        if (typed, machine) in self.decided: return self.decided[typed, machine]
        t, m = typed.replace(' ', ''), machine.replace(' ', '')
        if t == m: return 'yes'
        if t in self.plain and m in self.plain: return 'no'                       # two different English words
        if GROUPS.get(t, t) == GROUPS.get(m, m) or sound(t) == sound(m): return 'yes'
        urdu = lambda w: GROUPS.get(w, sound(w)) in self.sounds
        if urdu(t) and (urdu(m) or m in self.plain): return 'ask' if close(t, m) else 'no'      # each is a word of its own: mera/meri, mulk/milk
        if m not in self.english and sound(t) == open_end(m): return 'yes'
        a, b = shape(t), shape(m)
        if len(a[0]) >= 3 and a == b: return 'yes'
        return 'ask' if alike and (close(t, m) or a[0] and a[0] == b[0] or difflib.SequenceMatcher(None, t, m).ratio() >= .65) else 'no'

# ---- comparing one clip
def align(typed, machine, judge=None, clip=None):
    """Fewest errors that turn a stretch of the machine's words into the typed ones, as steps (kind, typed from, to, machine
    from, to). Machine words before the first and after the last typed word are no errors, so the stretch is found and not given.
    Leaving out words of the `clip` (from, to) in this way still weighs half an error in the choice of the stretch, so that typing
    from the right place is matched there. With a judge, respellings match, and one word may match two or three."""
    n, m = len(typed), len(machine); UNIT = 1000; big = 10 ** 9
    first, last = clip or (0, 0); left_out = [UNIT // 2 * (min(max(j, first), last) - first) for j in range(m + 1)]       # words of the clip before j
    cost = [left_out[:]] + [[big] * (m + 1) for _ in range(n)]; back = [[None] * (m + 1) for _ in range(n + 1)]
    near = lambda t, w: 1 + (shape(t)[0][:2] == shape(w)[0][:2]) if t[0] == w[0] else 0      # breaks ties between equal counts
    for i in range(n):
        row, below = cost[i], cost[i + 1]; t = typed[i]; free = t == UNCLEAR
        for j in range(m + 1):
            c = row[j]
            if i and j < m and c + UNIT < row[j + 1]: row[j + 1] = c + UNIT; back[i][j + 1] = (i, j, 'add')
            if c + (0 if free else UNIT) < below[j]: below[j] = c + (0 if free else UNIT); back[i + 1][j] = (i, j, 'free' if free else 'miss')
            if j == m: continue
            if free: step, kind = 0, 'free'
            elif t == machine[j]: step, kind = 0, 'same'
            elif judge and judge.same(t, machine[j]): step, kind = 1, 'spelling'
            else: step, kind = UNIT - near(t, machine[j]), 'swap'
            if c + step < below[j + 1]: below[j + 1] = c + step; back[i + 1][j + 1] = (i, j, kind)
            if free:
                for l in (2, 3):
                    if j + l <= m and c + 1 < below[j + l]: below[j + l] = c + 1; back[i + 1][j + l] = (i, j, 'free')
            if not judge or free or t[0] != machine[j][0]: continue
            for k, l in ((1, 2), (1, 3), (2, 1), (3, 1)):
                if i + k > n or j + l > m or UNCLEAR in typed[i:i + k]: continue
                verdict = judge.joined(' '.join(typed[i:i + k]), ' '.join(machine[j:j + l]))
                step, kind = (1, 'spelling') if verdict == 'yes' else (max(k, l) * UNIT - 10, 'swap')
                if verdict != 'no' and c + step < cost[i + k][j + l]: cost[i + k][j + l] = c + step; back[i + k][j + l] = (i, j, kind)
    path = []; i, j = n, min(range(m + 1), key=lambda j: cost[n][j] + left_out[m] - left_out[j])
    while i: a, b, kind = back[i][j]; path.append((kind, a, i, b, j)); i, j = a, b
    return path[::-1]

def tally(path):
    """Wrong, missing and added words. One word set against two counts as one wrong and one missing or added."""
    size = [(b - a, y - x) for kind, a, b, x, y in path if kind in ('swap', 'miss', 'add')]
    out = {'swapped': sum(min(k, l) for k, l in size), 'missing': sum(max(k - l, 0) for k, l in size), 'added': sum(max(l - k, 0) for k, l in size)}
    return {**out, 'errors': sum(out.values())}

def stretches(path, spoken, written):
    """Every run of steps without a match, and whether there the machine wrote English for Urdu speech: at least three words on both
    sides, two thirds of them Urdu in what was typed and two thirds English in the transcript."""
    for missed, run in itertools.groupby(path, key=lambda p: p[0] in ('swap', 'miss', 'add')):
        if not missed: continue
        run = list(run); t = spoken[run[0][1]:run[-1][2]]; m = written[run[0][3]:run[-1][4]]
        yield run, min(len(t), len(m)) >= 3 and t.count('urdu') >= 2 / 3 * len(t) and m.count('english') >= 2 / 3 * len(m)

def language(text, judge, own=()):
    """English or Urdu for each word. Words used in both (to, main, school), and English words that are this typist's spelling of an Urdu
    one (`own`: may, app, both), take the language of the nearest clear word."""
    clear = ['' if w == UNCLEAR or w in own else 'english' if w in judge.plain else '' if w in judge.english else 'urdu' for w in text]
    spots = [i for i, x in enumerate(clear) if x]
    return [clear[min(spots, key=lambda s: (abs(s - i), s > i))] if spots else 'urdu' for i in range(len(text))]

def interval(top, bottom, less_top=None, less_bottom=None, seed=2026):
    """The ratio of two sums over clips, in per cent, or the difference of two such ratios, with a 95% bootstrap interval that redraws whole clips."""
    parts = [np.array(x, float) for x in (top, bottom, less_top, less_bottom) if x is not None]
    def share(pick):
        a = [x[pick].sum(-1) for x in parts]; first = 100 * a[0] / np.maximum(a[1], 1); return first - 100 * a[2] / np.maximum(a[3], 1) if len(a) > 2 else first
    value = round(float(share(slice(None))), 1)
    if len(top) < ENOUGH: return {'value': value, 'low': None, 'high': None}
    low, high = np.percentile(share(np.random.default_rng(seed).integers(0, len(top), (RESAMPLES, len(top)))), [2.5, 97.5])
    return {'value': value, 'low': round(float(low), 1), 'high': round(float(high), 1)}

# ---- the sheets
def column(path, tab, heading):
    """{clip number: cell} for one column of a filled sheet."""
    if not path.exists(): return {}
    rows = load_workbook(path, data_only=True)[tab].iter_rows(values_only=True); head = [str(h or '') for h in next(rows)]
    at = next(i for i, h in enumerate(head) if h.startswith(heading))
    return {r[0]: r[at] for r in rows if isinstance(r[0], (int, float)) and r[at] not in (None, '') and str(r[at]).strip()}

def answers(path):
    """What a person wrote in the last column of 3-same-word.xlsx."""
    rows = load_workbook(path)['Pairs'].iter_rows(min_row=2, max_col=6, values_only=True) if path.exists() else []
    return {(str(r[0]), str(r[1])): 'yes' if str(r[5]).strip().lower()[0] == 'y' else 'no' for r in rows if r[0] and str(r[5] or '').strip().lower()[:1] in ('y', 'n')}

def write_pairs(path, pairs, decided):
    """Every pair of unlike words that met: first the ones a person must settle, then those the rule kept apart, then those it accepted."""
    wb = Workbook(); ws = wb.active; ws.title = 'Pairs'; line = Side(style='thin', color='D0D0D0'); box = Border(left=line, right=line, top=line, bottom=line)
    fill = lambda colour: PatternFill('solid', start_color=colour, end_color=colour); says = {'yes': 'yes', 'no': 'no', 'ask': 'not sure'}
    heads = [('You typed', 20), ('The transcript has', 22), ('Times', 8), ('Where', 62), ('The rule says', 12), ('Same word, only spelled differently? yes or no', 24)]
    rows = sorted(pairs.items(), key=lambda x: (('ask', 'no', 'yes').index(x[1]['rule']) + (x[1]['rule'] == 'ask' and x[0] in decided) / 2, -x[1]['times'], x[0]))
    for c, (name, width) in enumerate(heads, 1):
        cell = ws.cell(1, c, name); cell.font = Font(name='Arial', size=10, bold=True); cell.fill = fill('F2F2F2'); cell.border = box; cell.alignment = Alignment(vertical='top', wrap_text=True); ws.column_dimensions['ABCDEF'[c - 1]].width = width
    for r, ((typed, machine), info) in enumerate(rows, 2):
        for c, value in enumerate((typed, machine, info['times'], info['where'], says[info['rule']], decided.get((typed, machine))), 1):
            cell = ws.cell(r, c, value); cell.font = Font(name='Arial', size=10); cell.border = box; cell.alignment = Alignment(vertical='top', wrap_text=True)
            if c != 3: cell.number_format = '@'
        if info['rule'] == 'ask' and (typed, machine) not in decided: ws.cell(r, 6).fill = fill('FFF9DB')
    ws.freeze_panes = 'A2'; wb.save(path)

def gaps(runs, typed, clip, lead, inside):
    """Where the transcript has three or more words in a row that were not typed: either they were missed, or nobody said them."""
    for run, translated in runs:
        for kind, part in itertools.groupby(run, key=lambda p: p[0]):
            part = list(part)
            if kind == 'add' and len(part) >= 3 and not translated:
                at = clip['start'] + (clip['stop'] - clip['start']) * (part[0][3] - lead) / max(inside, 1)
                yield f"clip {clip['clip']} near {f'{int(at // 3600)}:{int(at // 60 % 60):02d}' if at >= 3600 else int(at // 60)}:{int(at % 60):02d}, after \"{' '.join(typed[max(0, part[0][1] - 5):part[0][1]])}\""

def main(folder=HOME):
    folder = Path(folder); frozen = json.loads((folder / 'machine_text.json').read_text(encoding='utf-8')); clips = {c['clip']: c for c in frozen['clips']}
    glossary = json.loads((ROOT / 'scripts/05-romanize/roman_glossary.json').read_text(encoding='utf-8'))
    known = set(frozen['english_words'].split()), {w.lower() for r in glossary.values() for w in r.split()}
    decided = answers(folder / '3-same-word.xlsx'); judge, rules = Judge(*known, decided), Judge(*known, {})
    filled = {int(k): str(v) for k, v in column(folder / '1-transcribe.xlsx', 'Clips', 'Type every word').items()}
    if script := [k for k, v in filled.items() if re.search('[\u0600-\u06ff]', v)]: print('Typed in Urdu script, so left out (use Roman letters): clips', *script)
    typed = {k: words(v) for k, v in sorted(filled.items()) if k not in script}; typed = {k: v for k, v in typed.items() if v}
    ratings = {int(k): float(v) for k, v in column(folder / '2-rate-translation.xlsx', 'Clips', 'Rating').items()}
    if not typed: sys.exit('No typed clips yet: fill in 1-transcribe.xlsx first.')
    rows, pairs, again, found = [], {}, [], {}
    for k, ref in typed.items():
        c = clips[k]; earlier, inside, later = (words(c[x]) for x in ('earlier', 'machine', 'later')); whole = earlier + inside + later
        at = len(earlier), len(earlier) + len(inside); every = align(ref, whole, clip=at); low = max(0, min(every[0][3], at[0]) - MARGIN); high = max(every[-1][4], at[1]) + MARGIN
        found[k] = whole, len(earlier), len(inside), every, [(kind, a, b, x + low, y + low) for kind, a, b, x, y in align(ref, whole[low:high], judge, (at[0] - low, at[1] - low))]
    own = {typed[k][a] for k, (whole, *_, path) in found.items() for kind, a, b, x, y in path if kind == 'spelling' and b - a == y - x == 1 and whole[x] not in judge.plain}
    for k, (whole, lead, inside, every, path) in found.items():
        c, ref = clips[k], typed[k]; first, last = path[0][3], path[-1][4]; heard = list(ref); pace = (c['stop'] - c['start']) / max(inside, 1)
        for kind, a, b, x, y in path:
            if kind == 'spelling' and b - a == y - x == 1: heard[a] = whole[x]       # may, matched with mein, is Urdu
        spoken, written = language(heard, judge, own), [''] * first + language(whole[first:last], judge); runs = list(stretches(path, spoken, written))
        turned = [p for run, translated in runs if translated for p in run]; real = [w != UNCLEAR for w in ref]
        row = {'clip': k, 'episode': c['episode'], 'words': sum(real), 'unclear': ref.count(UNCLEAR), 'machine_words': last - first,
               'typed_from': round(c['start'] + pace * (first - lead), 1), 'typed_to': round(c['start'] + pace * (last - lead), 1), 'every': tally(every), 'real': tally(path)}
        for tongue in ('english', 'urdu'):
            row[tongue] = {'words': sum(l == tongue and r for l, r in zip(spoken, real)), 'wrong': sum(spoken[i] == tongue for kind, a, b, *_ in path if kind in ('swap', 'miss') for i in range(a, b))}
        row['machine_english'] = written.count('english'); row['translated'] = {'words': sum(b - a for _, a, b, *_ in turned), 'urdu': sum(spoken[i] == 'urdu' for _, a, b, *_ in turned for i in range(a, b)), 'errors': tally(turned)['errors']}
        rest = row['words'] - row['translated']['words'], row['real']['errors'] - row['translated']['errors']; row['open'] = 0
        row['fits'] = 0 < first and last < len(whole) and rest[1] <= .6 * rest[0] and row['words'] >= .5 * inside       # false too if the typing runs past the kept text
        if row['fits']: again += gaps(runs, ref, c, lead, inside)
        for kind, a, b, x, y in path:
            t, m = ' '.join(ref[a:b]), ' '.join(whole[x:y])
            if kind not in ('spelling', 'swap') or t.replace(' ', '') == m.replace(' ', ''): continue
            info = pairs.setdefault((t, m), {'times': 0, 'rule': rules(t, m), 'where': f"clip {k}: ... {' '.join(ref[max(0, a - 4):a])} [{t}] {' '.join(ref[b:b + 4])} ..."}); info['times'] += 1
            row['open'] += max(b - a, y - x) * (info['rule'] == 'ask' and (t, m) not in decided)
        rows.append(row)
    for t, m in decided: pairs.setdefault((t, m), {'times': 0, 'rule': rules(t, m), 'where': ''})       # keep answers that are not needed just now
    N = [r['words'] for r in rows]; get = lambda name, part='errors': [r[name][part] for r in rows]
    result = {'clips': len(rows), 'words_typed': sum(N), 'unclear': sum(r['unclear'] for r in rows),
              'wer_every_difference': interval(get('every'), N), 'wer': interval(get('real'), N),
              'wer_if_open_pairs_match': interval([r['real']['errors'] - r['open'] for r in rows], N),
              'wer_without_translated': interval([r['real']['errors'] - r['translated']['errors'] for r in rows], [n - r['translated']['words'] for n, r in zip(N, rows)]),
              'urdu_written_in_english': interval(get('translated', 'urdu'), get('urdu', 'words')),
              'english_share': {'typed': interval(get('english', 'words'), N), 'transcript': interval([r['machine_english'] for r in rows], [r['machine_words'] for r in rows]),
                                'transcript_minus_typed': interval([r['machine_english'] for r in rows], [r['machine_words'] for r in rows], get('english', 'words'), N)},
              **{part: interval(get('real', part), N) for part in ('swapped', 'missing', 'added')},
              'wrong_or_missing': {tongue: interval(get(tongue, 'wrong'), get(tongue, 'words')) | {'words': sum(get(tongue, 'words'))} for tongue in ('english', 'urdu')},
              'open_pairs': sum(p not in decided and i['rule'] == 'ask' for p, i in pairs.items()), 'pairs_answered_by_a_person': len(decided)}
    if ratings:
        r = np.array(list(ratings.values())); mean = interval(r, np.ones(len(r)))
        result['translation'] = {'clips': len(r), 'mean_rating': {k: v if v is None else round(v / 100, 2) for k, v in mean.items()}, 'rated_4_or_5': interval(r >= 4, np.ones(len(r)))}
    target = HERE / 'results/transcript_accuracy.json' if folder.resolve() == HOME.resolve() else folder / 'transcript_accuracy.json'
    target.write_text(json.dumps({**result, 'listen_again': again, 'per_clip': rows}, indent=1), encoding='utf-8')
    show = lambda x: f"{x['value']:5.1f}%" + (f"  ({x['low']} to {x['high']})" if x['low'] is not None else '')
    print(f"{result['clips']} of {len(clips)} clips, {result['words_typed']:,} words typed\n\nWord error rate, spelling ignored      {show(result['wer'])}\nWord error rate, every difference      {show(result['wer_every_difference'])}")
    print(f"  wrong word {result['swapped']['value']}%, missing {result['missing']['value']}%, added {result['added']['value']}%")
    print('Spoken words wrong or missing: ' + ', '.join(f"{t.title()} {show(x).strip()}" for t, x in result['wrong_or_missing'].items()))
    print(f"Urdu speech written in English: {show(result['urdu_written_in_english']).strip()} of Urdu words; error rate without it {show(result['wer_without_translated']).strip()}")
    print(f"English words: {show(result['english_share']['typed']).strip()} as typed, {show(result['english_share']['transcript']).strip()} in the transcript")
    if ratings: print(f"English translation: {len(ratings)} rated, mean {result['translation']['mean_rating']['value']} of 5, {result['translation']['rated_4_or_5']['value']:.0f}% rated 4 or 5")
    if len(rows) < ENOUGH: print(f'Too few clips to judge the transcript or give a range: that takes at least {ENOUGH}, better 20.')
    if odd := [r['clip'] for r in rows if not r['fits']]: print('Hardly match the transcript, cover less than half a clip or run a minute past it, so check the row and the times: clips', *odd)
    if again: print('\nListen to these again, in case you missed some words (if not, leave them):', *again, sep='\n  ')
    try: write_pairs(folder / '3-same-word.xlsx', pairs, decided)
    except PermissionError: sys.exit('Close 3-same-word.xlsx in Excel and run this again.')
    if result['open_pairs']: print(f"\n{result['open_pairs']} word pairs need your yes or no in 3-same-word.xlsx (they come first, in yellow). Counted as errors until then;\nif all were the same word, the first figure would be {result['wer_if_open_pairs_match']['value']}%. Answer, save, and run this again.")

if __name__ == '__main__': main(*sys.argv[1:2])
