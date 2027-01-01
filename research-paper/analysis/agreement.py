"""Cohen's kappa between the project's labels and a filled-in annotation/second_annotator.csv (or the file given)."""
import csv, json, sys
from collections import Counter
from pathlib import Path
import numpy as np
HERE = Path(__file__).resolve().parent; ROOT = HERE.parents[1]
path = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE.parent / 'annotation/second_annotator.csv'
labels = json.loads((ROOT / 'app/tools/question_labels.json').read_text(encoding='utf-8'))
known = {s['id'] for c in json.loads((ROOT / 'app/tools/config.json').read_text(encoding='utf-8'))['categories'] for s in c['subcategories']}
pairs = []
for r in csv.DictReader(open(path, encoding='utf-8-sig')):
    code = r['main_subcategory'].strip()
    if code and code not in known: sys.exit(f"episode {r['episode']} question {r['question']}: unknown code {code}")
    if code: pairs.append((labels[r['episode']][int(r['question']) - 1].split()[0], code))
if not pairs: sys.exit('No labels filled in yet.')
def kappa(p):
    n = len(p); a, b = Counter(x for x, _ in p), Counter(y for _, y in p)
    seen, chance = sum(x == y for x, y in p) / n, sum(a[k] * b[k] for k in a) / n ** 2
    return seen, (seen - chance) / (1 - chance) if chance < 1 else 1.0
rng = np.random.default_rng(7)
for name, p in (('subcategory', pairs), ('category', [(x.split('.')[0], y.split('.')[0]) for x, y in pairs])):
    draws = [kappa([p[i] for i in rng.integers(0, len(p), len(p))])[1] for _ in range(1000)]
    s, k = kappa(p); print(f'{name}: n={len(p)}, agreement {s:.1%}, kappa {k:.3f} (95% {np.percentile(draws, 2.5):.3f} to {np.percentile(draws, 97.5):.3f})')
