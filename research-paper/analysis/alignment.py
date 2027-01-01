"""What time alignment adds (Appendix B): word vectors learned with and without the Roman Urdu subtitles.

    python alignment.py titles          the mostly Roman Urdu titles, by the rule in roman_titles()
    python alignment.py vectors SEEDS   trains both kinds of word vectors for each seed, such as 7,8,9
    python alignment.py test GROUPS     sorts every question with each of them, in the ten groups of evaluate.py (0,1,2 for some)
    python alignment.py report          results/alignment.json

As in ganji-model/evaluate.py without --strict, the word vectors have read the subtitles of the test episodes, but
the labels of those episodes are never used. The vectors in ganji-model/weights go through the same test as
"shipped", to check this script against ganji-model/results.json. Finished parts are kept in .cache.
"""
import collections, gc, json, os, sys, time
from pathlib import Path
HERE = Path(__file__).resolve().parent
PLAIN = HERE.parents[1] / '.cache/paper-baselines/numpy-plain'
if PLAIN.is_dir(): sys.path.insert(0, str(PLAIN))   # Anaconda's numpy and PyTorch each bring an OpenMP runtime, and they clash
if sys.argv[1:2] != ['vectors']: os.environ.update(CUDA_VISIBLE_DEVICES='-1', OMP_NUM_THREADS='4', OPENBLAS_NUM_THREADS='4')   # the test is small, and repeats exactly on the processor
import numpy as np
import encoder_baseline as B
import corpus, vectors as V
from evaluate import agreement, translation_check

G, rows, codes, truth, cat_of = B.G, B.rows, B.codes, B.truth, B.cat_of
KINDS = {'aligned': 2, 'english': 0}   # English words that each Roman Urdu word learns from
TIMES = 5                              # how much more frequent in the Roman Urdu transcript a Roman Urdu word is

def roman_titles():
    """A word counts as Roman Urdu if it is at least TIMES as frequent in the Roman Urdu transcript as in the English
    one, or in neither. A title is mostly Roman Urdu if more than half of its words are. Accuracy played no part."""
    path = B.RUNS / 'word_counts.json'
    if not path.exists():
        counts = {}
        for name, folder in (('roman', corpus.ROMAN), ('english', corpus.ENGLISH)):
            counts[name] = collections.Counter()
            for p in sorted(Path(folder).glob('episode_*.srt')):
                if int(p.stem.split('_')[1]) <= 243: counts[name].update(corpus.words(p.read_text(encoding='utf-8-sig')))
        path.write_text(json.dumps(counts))
    counts = json.loads(path.read_text()); size = {k: sum(v.values()) for k, v in counts.items()}
    rate = lambda name, w: counts[name].get(w, 0) / size[name]
    def share(title, times):
        w = corpus.words(title); return sum(rate('roman', x) >= times * rate('english', x) for x in w) / max(len(w), 1)
    return {times: np.array([share(r['title'], times) for r in rows]) for times in (2, 3, TIMES, 10)}

def vectors(seeds):
    plain = corpus.words; corpus.words = lambda text: [sys.intern(w) for w in plain(text)]   # one copy of each word, to save memory
    subtitles = {e: v for e, v in corpus.read_subtitles().items() if e <= 243}; corpus.words = plain
    for seed in seeds:
        for kind, aligned in KINDS.items():
            path = B.RUNS / f'vectors_{kind}_{seed}.npz'
            if path.exists(): continue
            start = time.time(); made = V.train_vectors(subtitles, aligned=aligned, seed=seed, log=None)
            unfinished = path.with_suffix('.tmp.npz'); made.save(unfinished); unfinished.replace(path)
            print(f'{kind} vectors, seed {seed}: {len(made.vocabulary):,} words, {time.time() - start:.0f} s', flush=True)
            del made; gc.collect()

class Profiles(G.WordProfiles):
    """The word-count side does not depend on the word vectors, so it is worked out once for all of them."""
    kept = {}
    def fit(self, bags, targets, classes, seeds=None):
        key = ('fit', tuple(map(id, bags)), seeds is not None)
        if key not in self.kept: self.kept[key] = super().fit(bags, targets, classes, seeds)
        return self.kept[key]
    def scores(self, bags):
        key = ('scores', id(self), tuple(map(id, bags)))
        if key not in self.kept: self.kept[key] = super().scores(bags)
        return self.kept[key]

def test(only=None, ks=range(10)):
    G.WordProfiles = Profiles
    files = {'shipped': G.WEIGHTS / 'vectors.npz', **{p.stem[8:]: p for p in sorted(B.RUNS.glob('vectors_*_*.npz')) if '.tmp' not in p.name}}
    if only: files = {n: files[n] for n in only}
    bare = [{**r, 'answer': '', 'opening': ''} for r in rows]   # the title with no text, as predict(title) reads it
    first = G.GanjiModel(V.WordVectors.load(files[next(iter(files))]), codes); full, none = first.prepare(rows), first.prepare(bare)
    for k in ks:
        a, b = B.split(k); start = time.time()
        for name, file in files.items():
            path = B.RUNS / f'alignment_{name}_{k}.npz'
            if path.exists(): continue
            made = V.WordVectors.load(file); model = G.GanjiModel(made, codes)
            here, there = model.with_vectors(full, made, rows), model.with_vectors(none, made, bare)
            model.fit([rows[i] for i in a], G.take(here, a), seed=7 + k)
            np.savez(path, text=model.scores(G.take(here, b)), title=model.scores(G.take(there, b)))
        Profiles.kept.clear(); gc.collect(); print(f'group {k + 1}/10: {time.time() - start:.0f} s', flush=True)

def report():
    shares = roman_titles(); roman = shares[TIMES] > .5; ep = np.array([r['episode'] for r in rows]); rng = np.random.default_rng(7)
    draws = np.array([np.bincount(rng.integers(0, 243, 243), minlength=243) for _ in range(5000)])
    names = sorted({p.stem[10:].rsplit('_', 1)[0] for p in B.RUNS.glob('alignment_*_9.npz')}); right, summary, found = {}, {}, {}
    for name in names:
        s = {part: np.zeros((len(rows), len(codes))) for part in ('text', 'title')}
        for k in range(10):
            with np.load(B.RUNS / f'alignment_{name}_{k}.npz') as data:
                for part in s: s[part][B.split(k)[1]] = data[part]
        top = {part: v.argmax(1) for part, v in s.items()}
        right[name] = {(part, level): (t == truth if level == 'subcategory' else cat_of[t] == cat_of[truth]) for part, t in top.items() for level in ('category', 'subcategory')}
        found[name] = translation_check(V.WordVectors.load(G.WEIGHTS / 'vectors.npz' if name == 'shipped' else B.RUNS / f'vectors_{name}.npz'))
        summary[name] = {'all': agreement(s['text'], rows, codes), 'translations': found[name]['found'], 'which': found[name]['which']}
    sets = {'all, with text': (np.ones(len(rows), bool), 'text'), 'roman titles, with text': (roman, 'text'), 'roman titles, title only': (roman, 'title'), 'all, title only': (np.ones(len(rows), bool), 'title'),
            'at least half roman, with text': (shares[TIMES] >= .5, 'text'), 'at least half roman, title only': (shares[TIMES] >= .5, 'title')}   # a looser rule, as a check
    out = {'rule': {'times': TIMES, 'more_than': .5}, 'roman_titles': int(roman.sum()), 'share_mostly_english': float(1 - roman.mean()),
           'roman_titles_at_other_times': {str(t): int((v > .5).sum()) for t, v in shares.items()}, 'runs': summary, 'sets': {}}
    for label, (mask, part) in sets.items():
        entry = {'questions': int(mask.sum())}
        for level in ('category', 'subcategory'):
            per = {kind: np.array([right[n][part, level] for n in names if n.startswith(kind + '_')], dtype=float) for kind in KINDS}
            mean = {kind: v.mean(0) for kind, v in per.items()}; d = (mean['aligned'] - mean['english']) * mask
            size = draws @ np.bincount(ep - 1, weights=mask.astype(float), minlength=243); gain = draws @ np.bincount(ep - 1, weights=d, minlength=243) / np.maximum(size, 1)
            entry[level] = {**{kind: {'mean': float(v[mask].mean()), 'runs': per[kind][:, mask].mean(1).round(4).tolist()} for kind, v in mean.items()},
                            'gain': float(d[mask].mean()), 'gain_ci': np.percentile(gain[size > 0], [2.5, 97.5]).tolist(), 'gain_questions': float(d.sum()),
                            'shipped': float(right['shipped'][part, level][mask].mean()) if 'shipped' in right else None}
        out['sets'][label] = entry
    out['titles'] = [{'episode': r['episode'], 'question': r['order'], 'title': r['title'], 'roman_share': round(float(s), 2)} for r, s, m in zip(rows, shares[TIMES], roman) if m]
    (HERE / 'results/alignment.json').write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding='utf-8')
    print(json.dumps({k: v for k, v in out.items() if k != 'titles'}, indent=1, ensure_ascii=False))

if __name__ == '__main__':
    what, rest = sys.argv[1], sys.argv[2:]
    if what == 'titles':
        for times, share in roman_titles().items(): print(f'{times} times: {(share > .5).sum()} titles')
    elif what == 'vectors': vectors([int(s) for s in rest[0].split(',')])
    elif what == 'smoke': test(['shipped'], [0])
    elif what == 'test': test(ks=[int(k) for k in rest[0].split(',')] if rest else range(10))
    else: report()
