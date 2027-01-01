"""Two sheets for checking the transcripts by hand: 60 random one-minute clips to type out, and their English to rate.

    python make_transcript_sheet.py draw      picks the clips and freezes the machine's text in machine_text.json
    python make_transcript_sheet.py sheets    writes 1-transcribe.xlsx and 2-rate-translation.xlsx

The clips are a systematic random sample: the 243 episodes are laid end to end and one clip is taken every 1/60 of the
total, from a random start. Each edge moves to the longest pause within 4 seconds, so that no word is cut. Clips are
numbered so that 1-20 and 1-40 are spread over all episodes too. transcript_accuracy.py scores the filled sheets.
"""
import collections, json, random, re, sys
from pathlib import Path
HERE = Path(__file__).resolve().parent; ROOT = HERE.parents[1]; FOLDER = HERE.parent / 'transcript-check'
sys.path[:0] = [str(ROOT / 'scripts/.shared'), str(ROOT / 'ganji-model')]
from subtitles import parse, span
import corpus
CLIPS, LENGTH, REACH, SEED, CONTEXT, SLIP = 60, 60.0, 4.0, 2026, 12, 60.0      # SLIP: seconds of text kept on each side, in case a clip is typed from or to the wrong time
MACHINE = FOLDER / 'machine_text.json'
clean = lambda text: re.sub(r'\s+', ' ', re.sub(r'\[[^\]]*\]', ' ', text)).strip()

def cues(folder, episode):
    return [(*span(c), c.text) for c in parse((Path(folder) / f'episode_{episode:03d}.srt').read_text(encoding='utf-8-sig'))]

def pause(timed, target):
    """The best place to cut near a time: the number of the cue that follows it, and the moment itself."""
    best = None
    for i in range(1, len(timed)):
        before, after = timed[i - 1][1], timed[i][0]
        if after < target - REACH: continue
        if before > target + REACH: break
        moment = (before + after) / 2
        score = (after - before) + .3 * (timed[i - 1][2].rstrip()[-1:] in '.?!') - .03 * abs(moment - target)
        if best is None or score > best[0]: best = (score, i, moment)
    if best: return best[1], best[2]
    return sum(t[0] < target for t in timed), target

def draw():
    if MACHINE.exists(): sys.exit(f'{MACHINE.name} exists; the clips are already drawn')
    episodes = range(1, 244); video = {}
    for line in corpus.INDEX.read_text(encoding='utf-8').splitlines():
        if m := re.search(r'Episode (\d+)', line): current = int(m[1])
        if m := re.search(r'watch\?v=([\w-]{11})', line): video.setdefault(current, m[1])
    roman = {e: cues(corpus.ROMAN, e) for e in episodes}; length = {e: roman[e][-1][1] for e in episodes}
    step = sum(length.values()) / CLIPS; rng = random.Random(SEED); point = rng.random() * step; drawn = []
    passed = 0.0
    for e in episodes:
        while point < passed + length[e]:
            timed = roman[e]; target = max(0.0, min(point - passed, length[e] - LENGTH - REACH))
            first, start = (0, 0.0) if target < 1 else pause(timed, target)
            last, stop = pause(timed, start + LENGTH)
            text = lambda part: clean(' '.join(t for _, _, t in part))
            english = [t for a, b, t in cues(corpus.ENGLISH, e) if start <= (a + b) / 2 < stop]
            drawn.append({'episode': e, 'video': video[e], 'start': round(start, 2), 'stop': round(stop, 2),
                          'before': ' '.join(text(timed[:first]).split()[-CONTEXT:]), 'machine': text(timed[first:last]),
                          'after': ' '.join(text(timed[last:]).split()[:CONTEXT]), 'english': clean(' '.join(english)),
                          'earlier': text(t for t in timed[:first] if t[1] > start - SLIP), 'later': text(t for t in timed[last:] if t[0] < stop + SLIP)})
            point += step
        passed += length[e]
    numbered = []
    for third in range(3):   # every third clip along the run, in random order, then the next third
        part = drawn[third::3]; rng.shuffle(part); numbered += part
    count = {name: collections.Counter() for name in ('roman', 'english')}
    for name, folder in (('roman', corpus.ROMAN), ('english', corpus.ENGLISH)):
        for e in episodes: count[name].update(corpus.words((Path(folder) / f'episode_{e:03d}.srt').read_text(encoding='utf-8-sig')))
    size = {name: sum(c.values()) for name, c in count.items()}
    english = sorted(w for w, n in count['english'].items() if n >= 3 and count['roman'][w] / size['roman'] < 5 * n / size['english'])
    FOLDER.mkdir(exist_ok=True)
    MACHINE.write_text(json.dumps({'note': "The machine's text of each clip. Do not read it before the typing is finished.", 'seed': SEED, 'hours': round(sum(length.values()) / 3600, 1),
                                   'clips': [{'clip': i, **c} for i, c in enumerate(numbered, 1)],
                                   'english_words': ' '.join(english)}, ensure_ascii=False, indent=0), encoding='utf-8')
    print(f"{len(numbered)} clips from {len({c['episode'] for c in numbered})} episodes, one every {step / 3600:.2f} h")

HOW_TO_TYPE = [
    ('title', 'Transcript check: type 60 one-minute clips'),
    ('text', "A machine wrote the show's transcripts. Comparing them with what you hear gives the word error rate that the paper still lacks."),
    ('head', 'Before you start'),
    ('text', "Don't open the transcripts, 2-rate-translation.xlsx or machine_text.json until you have finished typing. Seeing the machine's version would sway yours."),
    ('text', 'Excel may change Urdu words while you type. To stop it: File > Options > Proofing > AutoCorrect Options, then untick "Replace text as you type".'),
    ('head', 'What to do'),
    ('text', '1.  In the Clips tab, click a link. The video opens three seconds before the clip. Turn captions off.'),
    ('text', "2.  In the yellow cell, type every word you hear, from everyone who speaks. Only fill in yellow cells, and the notes if you like."),
    ('text', "3.  The grey words on either side are said just before and just after the clip. Don't type those. A machine wrote them, so if you can't find them, go by the times."),
    ('text', '4.  Play the clip once more, fix what you missed, and save. A cell turns white once it has text.'),
    ('text', '5.  Go in order. You can stop after clip 20 or 40: each is a fair sample of the whole show. More clips give a more exact figure.'),
    ('head', 'How to type'),
    ('text', 'English words in English, Urdu words in Roman letters. Spell Urdu as you like, but in full: hai, not h. The Spelling guide tab shows how the transcripts write common words. Using the same spellings leaves fewer pairs to check afterwards.'),
    ('text', 'Keep repeated words (aap ko aap ko batana hai). Leave out unfinished words (th-), uh, um, laughter and breathing.'),
    ('text', 'Write numbers as words: twenty thousand, not 20,000. Type swear words in full. Capitals and punctuation don\'t count.'),
    ('text', "If you can't make out a word or two after three tries, type [?] in their place."),
    ('head', 'Example (made up)'),
    ('example', [('Start after these words', '... aur us ne mujhe kaha ke'),
                 ('Type every word you hear', 'yaar dekho I I told him ke yeh kaam nahi hoga, you know, kyunke us ke paas sirf do hazaar [?] thay aur woh'),
                 ('Stop before these words', 'bhi kisi dost se liye thay ...')]),
    ('head', 'When you stop'),
    ('text', 'Rate the same clips in 2-rate-translation.xlsx, then run:  python research-paper/analysis/transcript_accuracy.py')]
SCALE = [(5, 'All of the meaning is there'), (4, 'Most of it'), (3, 'Much of it'), (2, 'Little of it'), (1, 'None of it')]
HOW_TO_RATE = [
    ('title', 'Transcript check: rate the English of the same clips'),
    ('text', 'Open this only after you have finished 1-transcribe.xlsx.'),
    ('text', "The machine also turned the speech straight into English, and the paper's model reads that English. This sheet asks how much of the meaning it keeps."),
    ('head', 'What to do'),
    ('text', '1.  In the Clips tab, listen to the clip again, or read what you typed.'),
    ('text', '2.  Read the English and give it a number in the yellow cell. Rate only the clips you typed.'),
    ('text', '3.  Judge the meaning, not the grammar. The first or last sentence may be cut short or start early: ignore that.'),
    ('head', 'The scale'),
    ('example', [(str(n), text) for n, text in SCALE]),
    ('head', 'Example (made up)'),
    ('example', [('You heard', 'yaar main job chhor ke apna business karna chahta hoon lekin abbu nahi maan rahe'),
                 ('English', 'I want to leave my job and do business, but my father is not.'),
                 ('Rating', '4: the last part is cut, the rest is right')])]

def clock(t):
    t = round(t); return f'{t // 3600}:{t // 60 % 60:02d}:{t % 60:02d}' if t >= 3600 else f'{t // 60}:{t % 60:02d}'

def workbook(path, how, columns, rows, rating=False, guide=None):
    """A 'How to' tab, a 'Clips' tab with yellow cells to fill, and optionally the spelling guide."""
    from openpyxl import Workbook
    from openpyxl.formatting.rule import FormulaRule
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
    from openpyxl.utils import get_column_letter as letter
    from openpyxl.worksheet.datavalidation import DataValidation
    font = lambda **k: Font(name='Arial', size=k.pop('size', 10), **k)
    fill = lambda colour: PatternFill('solid', start_color=colour, end_color=colour)
    line = Side(style='thin', color='D0D0D0'); box = Border(left=line, right=line, top=line, bottom=line)
    top = lambda **k: Alignment(vertical='top', wrap_text=True, **k); YELLOW, GREY = 'FFF9DB', 'F2F2F2'
    wb = Workbook(); ws = wb.active; ws.title = 'How to'; ws.sheet_view.showGridLines = False
    ws.column_dimensions['A'].width = 27; ws.column_dimensions['B'].width = 118; r = 1
    def put(sheet, row, column, value, style, **more):
        cell = sheet.cell(row, column, value); cell.font = style
        for k, v in more.items(): setattr(cell, k, v)
        return cell
    for kind, value in how:         # headings on the left, text on the right; rows take the height of their text
        if kind == 'title': put(ws, r, 1, value, font(size=15, bold=True)); ws.row_dimensions[r].height = 28; r += 1
        elif kind == 'head': ws.row_dimensions[r].height = 9; r += 1; put(ws, r, 1, value, font(bold=True), alignment=top())
        elif kind == 'text': put(ws, r, 2, value, font(), alignment=top()); r += 1
        else:
            r += 1
            for name, text in value: put(ws, r, 1, name, font(), alignment=top(), border=box, fill=fill(GREY)); put(ws, r, 2, text, font(), alignment=top(), border=box); r += 1
    ws = wb.create_sheet('Clips'); ws.sheet_view.showGridLines = False; ws.freeze_panes = 'B2'
    for c, (name, width, _) in enumerate(columns, 1):
        put(ws, 1, c, name, font(bold=True), alignment=top(), border=box, fill=fill(GREY)); ws.column_dimensions[letter(c)].width = width
    ws.row_dimensions[1].height = 30; r = 2; filled = []
    for n, row in enumerate(rows, 1):
        for c, (value, (_, _, style)) in enumerate(zip(row, columns), 1):
            cell = put(ws, r, c, None if style == 'link' else value, font(color='6B6B6B', italic=True) if style == 'context' else font(), alignment=top(), border=box)
            if style == 'link': cell.value, cell.hyperlink = value; cell.font = font(color='0563C1', underline='single')
            if style in ('fill', 'notes'): cell.number_format = '@' if not rating or style == 'notes' else '0'
            if style == 'fill':
                cell.fill = fill(YELLOW); filled.append(cell.coordinate)
                if rating: cell.alignment = Alignment(horizontal='center', vertical='top')
        r += 1
        if n in (20, 40):
            ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=len(columns))
            put(ws, r, 1, f'Clips 1 to {n} are a fair sample. You can stop here, or go on for a more exact figure.', font(bold=True), alignment=Alignment(vertical='center'), fill=fill(GREY))
            ws.row_dimensions[r].height = 24; r += 1
    column = filled[0].rstrip('0123456789'); area = f'{filled[0]}:{filled[-1]}'
    ws.conditional_formatting.add(area, FormulaRule(formula=[f'LEN(TRIM({filled[0]}))>0'], fill=fill('FFFFFF')))
    if rating:
        rule = DataValidation(type='list', formula1='"5,4,3,2,1"', allow_blank=True, showErrorMessage=True, errorTitle='Rating', error='Use a whole number from 5 (all of the meaning) to 1 (none).')
        ws.add_data_validation(rule); rule.add(area)
    ws.print_title_rows = '1:1'
    if guide:
        ws = wb.create_sheet('Spelling guide'); ws.sheet_view.showGridLines = False
        put(ws, 1, 1, 'How the transcripts write the most common Urdu words', font(size=13, bold=True)); ws.row_dimensions[1].height = 22
        put(ws, 2, 1, 'A help, not a rule. Urdu script writes some pairs alike (is/us, in/un, kya/kiya): type the one you hear, and the check counts them as the same word.', font())
        deep = -(-len(guide) // 5)
        for k, (urdu, roman) in enumerate(guide):
            c, row = 1 + 3 * (k // deep), 4 + k % deep
            put(ws, row, c, urdu, font(size=11), alignment=Alignment(horizontal='right'), border=box); put(ws, row, c + 1, roman, font(), border=box)
        for k in range(15): ws.column_dimensions[letter(k + 1)].width = (14, 12, 3)[k % 3]
    for ws in wb:
        ws.page_setup.orientation = 'landscape'; ws.page_setup.paperSize = 9; ws.page_setup.fitToWidth = 1; ws.page_setup.fitToHeight = 0; ws.sheet_properties.pageSetUpPr.fitToPage = True
    wb.save(path)

def sheets():
    names = [FOLDER / '1-transcribe.xlsx', FOLDER / '2-rate-translation.xlsx']
    if there := [p.name for p in names if p.exists()]: sys.exit(f"{' and '.join(there)}: already there, and may hold typed work; not overwriting")
    clips = json.loads(MACHINE.read_text(encoding='utf-8'))['clips']; guide = collections.defaultdict(list)
    for urdu, roman in json.loads((ROOT / 'scripts/05-romanize/roman_glossary.json').read_text(encoding='utf-8')).items():
        if len(guide) == 150 and roman not in guide: break
        guide[roman].append(urdu)
    link = lambda c: (f"Open episode {c['episode']}", f"https://www.youtube.com/watch?v={c['video']}&t={max(0, int(c['start']) - 3)}s")
    time = lambda c: f"{clock(c['start'])} to {clock(c['stop'])}"
    workbook(names[0], HOW_TO_TYPE, [('Clip', 6, 'plain'), ('Listen', 17, 'link'), ('Time', 11, 'plain'), ('Start after these words', 25, 'context'), ('Type every word you hear', 82, 'fill'),
                                     ('Stop before these words', 25, 'context'), ('Notes (optional)', 18, 'notes')],
             [(c['clip'], link(c), time(c), '... ' + c['before'], None, c['after'] + ' ...', None) for c in clips], guide=[(' / '.join(u), r) for r, u in guide.items()])
    workbook(names[1], HOW_TO_RATE, [('Clip', 6, 'plain'), ('Listen', 17, 'link'), ('Time', 11, 'plain'), ("The machine's English", 100, 'plain'), ('Rating (5 = all of the meaning, 1 = none)', 21, 'fill'), ('Notes (optional)', 28, 'notes')],
             [(c['clip'], link(c), time(c), c['english'], None, None) for c in clips], rating=True)
    print('wrote', *(p.name for p in names))

if __name__ == '__main__':
    {'draw': draw, 'sheets': sheets}[sys.argv[1]]()
