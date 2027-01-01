"""Further statistics for the Telematics and Informatics version: hard-to-raise subjects and places abroad.

The list of hard-to-raise subcategories is a judgement made for this paper, not part of the original labelling.
Episodes 1-243; comment segments are left out. Intervals resample whole episodes.
"""
import collections, json
from pathlib import Path
import numpy as np
HERE = Path(__file__).resolve().parent
text = (HERE.parents[1] / 'app/data/summary.js').read_text(encoding='utf-8')
data = json.loads(text[text.index('{'):].rstrip().rstrip(';'))
Q = [q for q in data['questions'] if q['ep'] <= 243 and q['sub'] != 'show.comments']
P = data['places']
HARD = {'love.intimacy', 'love.cheating', 'love.divorce', 'love.spouse', 'family.toxic', 'family.secrets',
        'mind.depression', 'mind.addiction', 'mind.trauma', 'society.gender'}
rng = np.random.default_rng(7)
draw = rng.integers(0, 243, (2000, 243))
def share(test, rows=Q):
    n, k = np.zeros(243), np.zeros(243)
    for q in rows: n[q['ep'] - 1] += 1; k[q['ep'] - 1] += test(q)
    b = k[draw].sum(1) / n[draw].sum(1)
    return {'k': int(k.sum()), 'n': int(n.sum()), 'share': k.sum() / n.sum(), 'ci': np.percentile(b, [2.5, 97.5]).tolist(),
            'blocks': [float(k[i].sum() / n[i].sum()) for i in np.array_split(np.arange(243), 4)]}
home = {i for i, p in enumerate(P) if p['region'].lower().startswith('pakistan') or p['name'] in ('Pakistan', 'Karachi', 'Lahore', 'Islamabad')}
south = home | {i for i, p in enumerate(P) if p['name'] == 'India'}
personal = [q for q in Q if q['sub'].split('.')[0] in ('love', 'family', 'mind', 'career', 'money', 'health', 'edu')]
out = {'hard': share(lambda q: q['sub'] in HARD), 'hard_any': share(lambda q: q['sub'] in HARD or bool(HARD & set(q['also']))),
       'abroad_named': share(lambda q: any(i not in south for i in q['places'])),
       'abroad_named_personal': share(lambda q: any(i not in south for i in q['places']), personal),
       'regions': collections.Counter(p['region'] for p in P)}
(HERE / 'results/social.json').write_text(json.dumps(out, indent=1, default=float), encoding='utf-8')
print(json.dumps(out, default=float)); print([(p['name'], p['region']) for p in P])
