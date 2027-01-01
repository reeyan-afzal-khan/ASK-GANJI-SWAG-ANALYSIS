"""Corpus statistics for the paper: episodes 1-243, whose labels were checked by hand.

Reads app/data/summary.js (built by app/run.sh). English word counts come from results/english_share_243.json, taken
from the summary.js of commit d22d5ff, the last build that still had the original transcripts of all 243 episodes.
"""
import collections, json
from pathlib import Path
import numpy as np
from scipy import stats

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
LAST, ROUNDS, rng = 243, 2000, np.random.default_rng(7)

text = (ROOT / 'app/data/summary.js').read_text(encoding='utf-8')
data = json.loads(text[text.index('{'):].rstrip().rstrip(';'))
Q = [q for q in data['questions'] if q['ep'] <= LAST]
E = [e for e in data['episodes'] if e['n'] <= LAST]
names = {c['id']: c['name'] for c in data['categories']}
subnames = {s['id']: s['name'] for c in data['categories'] for s in c['subcategories']}
cats = list(names)
ep = np.array([q['ep'] for q in Q])
cat = np.array([cats.index(q['sub'].split('.')[0]) for q in Q])
out = {}

out['corpus'] = {'episodes': len(E), 'questions': len(Q), 'hours': sum(e['duration'] for e in E) / 3600,
                 'speech_hours': sum(e['speech'] for e in E) / 3600, 'words_roman': sum(e['words'] for e in E),
                 'questions_with_second_subject': sum(bool(q['also']) for q in Q),
                 'second_in_other_category': sum(any(a.split('.')[0] != q['sub'].split('.')[0] for a in q['also']) for q in Q),
                 'q_per_episode_median': float(np.median(np.bincount(ep)[1:])),
                 'episode_minutes_median': float(np.median([e['duration'] for e in E]) / 60)}
english = {int(k): v for k, v in json.loads((HERE / 'results/english_share_243.json').read_text()).items()}
share = np.array([english[n][0] / english[n][1] for n in range(1, LAST + 1)])
rho = stats.spearmanr(np.arange(1, LAST + 1), share)
out['english_share'] = {'overall': sum(v[0] for v in english.values()) / sum(v[1] for v in english.values()),
                        'median': float(np.median(share)), 'iqr': np.percentile(share, [25, 75]).tolist(), 'min': float(share.min()), 'max': float(share.max()),
                        'spearman': rho.statistic, 'p': rho.pvalue,
                        'by_block': [float(b.mean()) for b in np.array_split(share, 4)]}

# Shares, with 95% ranges from resampling whole episodes.
table = np.zeros((LAST, len(cats)))
np.add.at(table, (ep - 1, cat), 1)
draw = rng.integers(0, LAST, (ROUNDS, LAST))
boot = table[draw].sum(1); boot /= boot.sum(1, keepdims=True)
out['shares'] = {c: {'n': int(table[:, i].sum()), 'share': table[:, i].sum() / table.sum(), 'ci': np.percentile(boot[:, i], [2.5, 97.5]).tolist()} for i, c in enumerate(cats)}
out['subcategories'] = [[s, subnames[s], n] for s, n in collections.Counter(q['sub'] for q in Q).most_common()]

# Trends: correlation of a category with episode number over questions; p from permuting whole episodes.
blocks = np.array_split(np.arange(LAST), 4)
totals = table.sum(1)
def slope(t, n):
    x = np.arange(LAST); mean = (n * x).sum() / n.sum()
    return ((x - mean)[:, None] * t).sum(0) / ((x - mean) ** 2 * n).sum()
seen = slope(table, totals)
null = np.array([slope(table[p], totals[p]) for p in (rng.permutation(LAST) for _ in range(5000))])
p = (1 + (np.abs(null) >= np.abs(seen)).sum(0)) / 5001
order = np.argsort(p); q = np.empty(len(p)); q[order] = np.minimum.accumulate((p[order] * len(p) / np.arange(1, len(p) + 1))[::-1])[::-1]
out['trend'] = {c: {'blocks': [float(table[b, i].sum() / table[b].sum()) for b in blocks], 'slope_pp_per_100_episodes': seen[i] * 1e4, 'p': p[i], 'q': q[i]} for i, c in enumerate(cats)}
out['block_episodes'] = [[int(b[0] + 1), int(b[-1] + 1), int(table[b].sum())] for b in blocks]

# The same test on viewer questions alone, because comment segments (show) grew late in the run and dilute the rest.
viewer = [i for i, c in enumerate(cats) if c not in ('show', 'other')]
tv = table[:, viewer]; nv = tv.sum(1)
seen = slope(tv, nv)
null = np.array([slope(tv[p], nv[p]) for p in (rng.permutation(LAST) for _ in range(5000))])
p = (1 + (np.abs(null) >= np.abs(seen)).sum(0)) / 5001
order = np.argsort(p); q = np.empty(len(p)); q[order] = np.minimum.accumulate((p[order] * len(p) / np.arange(1, len(p) + 1))[::-1])[::-1]
out['trend_viewer'] = {cats[c]: {'blocks': [float(tv[b, i].sum() / nv[b].sum()) for b in blocks], 'slope_pp_per_100_episodes': seen[i] * 1e4, 'p': p[i], 'q': q[i]} for i, c in enumerate(viewer)}
out['viewer_questions'] = [int(nv.sum()), [int(nv[b].sum()) for b in blocks]]
out['comment_segments_by_block'] = [sum(q_['sub'] == 'show.comments' and q_['ep'] - 1 in b for q_ in Q) for b in blocks]

# Second subjects: observed over expected if second categories were independent of the main one.
pair = np.zeros((len(cats), len(cats)))
for k, row in enumerate(Q):
    for c in {a.split('.')[0] for a in row['also']} - {cats[cat[k]]}:
        pair[cat[k], cats.index(c)] += 1
R, C = pair.sum(1), pair.sum(0)
expected = np.zeros_like(pair)
for i in range(len(cats)):
    rest = np.ones(len(cats), bool); rest[i] = False
    if C[rest].sum(): expected[i, rest] = R[i] * C[rest] / C[rest].sum()
out['pairs'] = sorted(([cats[i], cats[j], int(pair[i, j]), round(pair[i, j] / expected[i, j], 2)] for i in range(len(cats)) for j in range(len(cats)) if pair[i, j] >= 8), key=lambda r: -r[2])
out['cross_share'] = {c: float(np.mean([any(a.split('.')[0] != c for a in q['also']) for q in Q if q['sub'].startswith(c + '.')])) for c in cats}

# Answer length. Episodes grew longer, so lengths are also compared within ten blocks of episodes.
ok = np.array([bool(q['length']) and q['sub'] != 'show.comments' and cats[c] != 'other' for q, c in zip(Q, cat)])
length = np.array([q['length'] or 0 for q in Q]) / 60
decile = np.minimum((ep - 1) * 10 // LAST, 9)
logs = np.log(np.maximum(length, 1e-3)); res = np.zeros(len(Q))
for d in range(10):
    m = ok & (decile == d); res[m] = logs[m] - np.median(logs[m])
used = [i for i, c in enumerate(cats) if c != 'other']
def kw(v):
    h = stats.kruskal(*[v[ok & (cat == i)] for i in used]); n = ok.sum()
    return {'H': h.statistic, 'p': h.pvalue, 'epsilon2': h.statistic / (n - 1), 'n': int(n)}
out['length'] = {'all_median': float(np.median(length[ok])), 'raw_test': kw(length), 'adjusted_test': kw(res),
                 'spearman_episode': [float(v) for v in stats.spearmanr(ep[ok], length[ok])],
                 'by_block': [float(np.median(length[ok & np.isin(ep - 1, b)])) for b in blocks],
                 'by_category': {cats[i]: {'n': int((ok & (cat == i)).sum()), 'median': float(np.median(length[ok & (cat == i)])), 'iqr': np.percentile(length[ok & (cat == i)], [25, 75]).tolist(), 'ratio_adjusted': float(np.exp(np.median(res[ok & (cat == i)])))} for i in used}}

ages = [(cats[c], q['age']) for q, c in zip(Q, cat) if q['age'] is not None]
v = np.array([a for _, a in ages])
out['ages'] = {'n': len(v), 'median': float(np.median(v)), 'iqr': np.percentile(v, [25, 75]).tolist(), 'under30': float((v < 30).mean()),
               'by_category': {c: [sum(k == c for k, _ in ages), float(np.median([a for k, a in ages if k == c]))] for c in cats if sum(k == c for k, _ in ages) >= 10}}
asked = [q for q in Q if q['sub'] != 'show.comments']
place = collections.Counter(data['places'][i]['name'] for q in asked for i in set(q['places']))
out['places'] = {'askers': len(asked), 'with_place': sum(bool(q['places']) for q in asked), 'top': place.most_common(12)}

groups = data['answerWords']['groups']
out['words_all_247'] = {c: [w[0] for w in groups[c]['words']] for c in cats if c in groups}
(HERE / 'results/corpus.json').write_text(json.dumps(out, indent=1, default=float), encoding='utf-8')
print(json.dumps({k: out[k] for k in ('trend_viewer', 'viewer_questions', 'comment_segments_by_block')}, default=lambda x: round(float(x), 4)))
