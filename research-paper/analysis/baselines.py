"""Standard classifiers on the same ten episode groups as ganji-model/evaluate.py, plus the majority class.

The questions come from results/question_index_d22d5ff.md, the index the saved evaluation in ganji-model/results.json
used; 194 titles have had typing errors corrected since. One process per classifier: python baselines.py NAME, where NAME is majority, words, nb, lr or svm.
"""
import json, os, sys
os.environ.setdefault('OMP_NUM_THREADS', '2')
from pathlib import Path
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / 'ganji-model'))
from corpus import folds, labelled_questions, read_index, read_questions
import ganji_model as G
from evaluate import agreement, resampled

rows = [r for r in labelled_questions(read_questions(read_index(HERE / 'results/question_index_d22d5ff.md')), skip=set()) if r['episode'] <= 243]
groups = folds(rows)


class NoVectors:   # word-count classifiers never read the word vectors
    pass


model = G.GanjiModel(NoVectors())
codes, name = model.codes, sys.argv[1]
truth = np.array([codes.index(r['codes'][0]) for r in rows])
title = [model.title_bag(r['title']) for r in rows]
body = [model.word_bag(r['answer']) for r in rows]
scores = np.full((len(rows), len(codes)), -1e9)
if name not in ('majority', 'words'):
    from scipy.sparse import hstack
    from sklearn.feature_extraction import DictVectorizer
    from sklearn.feature_extraction.text import TfidfTransformer
    from sklearn.linear_model import LogisticRegression
    from sklearn.naive_bayes import ComplementNB
    from sklearn.svm import LinearSVC
opening = model.keyword_matrix(rows, whole_text=False) if name == 'words' else None
for held in groups:
    train = [i for i, r in enumerate(rows) if r['episode'] not in held]
    test = [i for i, r in enumerate(rows) if r['episode'] in held]
    if name == 'majority':
        scores[test] = np.bincount(truth[train], minlength=len(codes))
    elif name == 'words':
        targets = [[(truth[i], 1.0)] for i in train]
        seeds = {codes.index(c): model.word_bag(t) for c, t in model.described.items()}
        a = G.WordProfiles().fit([title[i] for i in train], targets, len(codes), seeds)
        b = G.WordProfiles().fit([body[i] for i in train], targets, len(codes))
        scores[test] = a.scores([title[i] for i in test]) + b.scores([body[i] for i in test]) + 0.1 * opening[test]
    else:
        parts = []
        for bags in (title, body):
            v, t = DictVectorizer(), TfidfTransformer(sublinear_tf=True)
            x = t.fit_transform(v.fit_transform([bags[i] for i in train]))
            parts.append((x, t.transform(v.transform([bags[i] for i in test]))))
        x, z = (hstack([p[k] for p in parts]).tocsr() for k in (0, 1))
        clf = {'nb': lambda: ComplementNB(), 'lr': lambda: LogisticRegression(C=10, class_weight='balanced', max_iter=100, tol=1e-3),
               'svm': lambda: LinearSVC(C=0.5, class_weight='balanced')}[name]().fit(x, truth[train])
        s = clf.predict_proba(z) if name == 'nb' else clf.decision_function(z)
        scores[np.ix_(test, clf.classes_)] = s
result = {'questions': len(rows), **agreement(scores, rows, codes)}
pred = scores.argmax(1)
def macro(t, p):
    f = []
    for c in sorted(set(t)):
        tp = sum(a == c and b == c for a, b in zip(t, p)); f.append(2 * tp / max(sum(a == c for a in t) + sum(b == c for b in p), 1))
    return float(np.mean(f))
top = lambda v: [codes[i].split('.')[0] for i in v]
result['macro_f1_subcategory'], result['macro_f1_category'] = macro(list(truth), list(pred)), macro(top(truth), top(pred))
(HERE / f'results/baseline_{name}.json').write_text(json.dumps(result, indent=1))
print(name, {k: round(v, 4) for k, v in result.items()})
