"""Multilingual encoder baselines on the ten episode groups of ganji-model/evaluate.py.

    python encoder_baseline.py embed               embeddings of every title and passage, saved in .cache
    python encoder_baseline.py frozen              logistic regression on those embeddings
    python encoder_baseline.py finetune FOLDS      fine-tunes the encoder; FOLDS such as 0,1,2 (each fold is saved)
    python encoder_baseline.py own FOLDS           the proposed model's scores, word vectors retrained without the test episodes
    python encoder_baseline.py report              accuracy, macro F1 and paired episode-resampled differences

Settings were fixed before any result was seen: no tuning on the test folds. The word embedding table stays as
downloaded in fine-tuning, and everything runs in full precision, which is faster than half on the T1000 used. The questions come from
results/question_index_d22d5ff.md, the index the saved evaluation used. The encoder is multilingual-e5-base,
an XLM-R model trained further for sentence embeddings, at the pinned revision in REVISION.
"""
import json, os, random, sys, time
from pathlib import Path
import numpy as np
# Everything runs from the local copy: no downloads, and none of the optional kernels from the hub.
os.environ.update(USE_HUB_KERNELS='NO', HF_HUB_OFFLINE='1')

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / 'ganji-model'))
from corpus import folds, labelled_questions, read_index, read_questions, read_subtitles
import ganji_model as G
from evaluate import agreement

CACHE = ROOT / '.cache/paper-baselines'
MODEL, REVISION = CACHE / 'multilingual-e5-base', 'd128750597153bb5987e10b1c3493a34e5a4502a'
RUNS = CACHE / 'runs'; RUNS.mkdir(parents=True, exist_ok=True)
TOKENS, EPOCHS, BATCH, RATE, HEAD_RATE, CATEGORY_LOSS, SEED = 320, 8, 16, 3e-5, 1e-3, 0.5, 7
PART = 4

rows = [r for r in labelled_questions(read_questions(read_index(HERE / 'results/question_index_d22d5ff.md')), skip=set()) if r['episode'] <= 243]
groups = folds(rows)
class NoVectors: pass
codes = G.GanjiModel(NoVectors()).codes
truth = np.array([codes.index(r['codes'][0]) for r in rows])
cats = sorted({c.split('.')[0] for c in codes})
cat_of = np.array([cats.index(c.split('.')[0]) for c in codes])
def split(k):
    return [i for i, r in enumerate(rows) if r['episode'] not in groups[k]], [i for i, r in enumerate(rows) if r['episode'] in groups[k]]

def tokenizer():
    from transformers import AutoTokenizer
    return AutoTokenizer.from_pretrained(MODEL)
def pooled(model, batch):
    h = model(**batch).last_hidden_state; m = batch['attention_mask'].unsqueeze(-1).to(h.dtype)
    return (h * m).sum(1) / m.sum(1)

def embed():
    import torch
    from transformers import AutoModel
    tok, model = tokenizer(), AutoModel.from_pretrained(MODEL).cuda().eval()
    texts, owner = [], []
    for i, r in enumerate(rows):
        ids = tok(r['answer'], add_special_tokens=False)['input_ids']
        # The whole passage, in pieces of 500 tokens, so that nothing is cut off.
        pieces = [tok.decode(ids[a:a + 500]) for a in range(0, max(len(ids), 1), 500)]
        for kind, t in [('t', r['title'])] + [('p', x) for x in pieces]: texts.append('query: ' + t); owner.append((i, kind))
    order = sorted(range(len(texts)), key=lambda j: len(texts[j])); out = np.zeros((len(texts), 768), np.float32); start = time.time()
    with torch.no_grad():
        for a in range(0, len(order), 32):
            part = order[a:a + 32]
            b = tok([texts[j] for j in part], padding=True, truncation=True, max_length=512, return_tensors='pt').to('cuda')
            out[part] = torch.nn.functional.normalize(pooled(model, b).float(), dim=1).cpu().numpy()
    assert np.isfinite(out).all()
    X = np.zeros((len(rows), 1536), np.float32)
    for v, (i, kind) in zip(out, owner): X[i, (slice(0, 768) if kind == 't' else slice(768, 1536))] += v
    X = np.concatenate([G.unit(X[:, :768]), G.unit(X[:, 768:])], 1)
    np.save(RUNS / 'embeddings.npy', X); print(len(texts), 'texts', round(time.time() - start), 's')

def frozen():
    from sklearn.linear_model import LogisticRegression
    X = np.load(RUNS / 'embeddings.npy')
    for name, part in (('frozen', slice(None)), ('frozen_title', slice(0, 768))):
        s = np.full((len(rows), len(codes)), -1e9)
        for k in range(10):
            a, b = split(k); clf = LogisticRegression(C=10, class_weight='balanced', max_iter=300).fit(X[a][:, part], truth[a])
            s[np.ix_(b, clf.classes_)] = clf.decision_function(X[b][:, part])
        np.save(RUNS / f'{name}.npy', s)

def finetune(ks, epochs=EPOCHS, limit=None):
    import torch, torch.nn.functional as F
    from transformers import AutoModel
    tok, cat_t = tokenizer(), torch.tensor(cat_of).cuda()
    enc = [tok(r['title'], r['answer'][:4000], truncation='only_second', max_length=TOKENS)['input_ids'] for r in rows]
    def batch(ix):
        n = max(len(enc[i]) for i in ix); ids = torch.full((len(ix), n), tok.pad_token_id); 
        for j, i in enumerate(ix): ids[j, :len(enc[i])] = torch.tensor(enc[i])
        return {'input_ids': ids.cuda(), 'attention_mask': (ids != tok.pad_token_id).long().cuda()}
    for k in ks:
        path = RUNS / f'finetune_{k}.npy'
        if path.exists() and not limit: continue
        torch.manual_seed(SEED + k); random.seed(SEED + k); a, b = split(k); start = time.time()
        if limit: a, b = a[:limit], b[:16]
        model = AutoModel.from_pretrained(MODEL).cuda().train(); head = torch.nn.Linear(768, len(codes)).cuda()
        model.embeddings.word_embeddings.weight.requires_grad_(False)
        body = [p for p in model.parameters() if p.requires_grad]
        opt = torch.optim.AdamW([{'params': body, 'lr': RATE}, {'params': head.parameters(), 'lr': HEAD_RATE}], weight_decay=0.01)
        steps = epochs * -(-len(a) // BATCH)
        sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda t: min((t + 1) / max(1, .1 * steps), max(0, (steps - t) / (.9 * steps))))
        for e in range(epochs):
            random.shuffle(a); total = 0
            for j in range(0, len(a), BATCH):
                step = a[j:j + BATCH]
                for m in range(0, len(step), PART):   # a batch goes through in parts, to fit the GPU; the gradient is the same
                    ix = step[m:m + PART]; y = torch.tensor(truth[ix]).cuda()
                    lp = F.log_softmax(head(F.dropout(pooled(model, batch(ix)), .1)), 1)
                    cl = torch.stack([torch.logsumexp(lp[:, cat_t == c], 1) for c in range(len(cats))], 1)
                    loss = (F.nll_loss(lp, y) + CATEGORY_LOSS * F.nll_loss(cl, cat_t[y])) * len(ix) / len(step)
                    loss.backward(); total += loss.item()
                torch.nn.utils.clip_grad_norm_([*body, *head.parameters()], 1.0); opt.step(); sched.step(); opt.zero_grad()
            print(f'fold {k} epoch {e + 1}: loss {total / -(-len(a) // BATCH):.3f}, {time.time() - start:.0f} s', flush=True)
        model.eval(); out = []
        with torch.no_grad():
            for j in range(0, len(b), 32): out.append(head(pooled(model, batch(b[j:j + 32])).float()).float().cpu().numpy())
        out = np.concatenate(out); assert np.isfinite(out).all()
        print(f'fold {k}: subcategory {(out.argmax(1) == truth[b]).mean():.3f}, memory {torch.cuda.max_memory_allocated() / 1e9:.1f} GB', flush=True)
        if not limit: np.save(path, out)
        del model, head, opt

def own(ks):
    from vectors import train_vectors
    subtitles = {e: v for e, v in read_subtitles().items() if e <= 243}
    for k in ks:
        path = RUNS / f'own_{k}.npy'
        if path.exists(): continue
        a, b = split(k); start = time.time(); model = G.GanjiModel(train_vectors(subtitles, skip=groups[k], log=None), codes)
        model.fit([rows[i] for i in a], seed=SEED + k); s = model.temperature * model.scores(model.prepare([rows[i] for i in b]))
        np.save(path, s); print(f'own fold {k}: subcategory {(s.argmax(1) == truth[b]).mean():.3f}, {time.time() - start:.0f} s', flush=True)

def confidence(s):
    """How honest the stated probabilities are: as given, and after one temperature that is fitted on the other
    folds, so that every model gets the same chance. Error: ten bands with equal numbers of questions."""
    def loss(x, y): return -np.log(np.maximum(G.softmax(x)[np.arange(len(y)), y], 1e-12)).mean()
    def stats(p):
        top, right = p.max(1), p.argmax(1) == truth; sure = top >= .6
        return {'mean_confidence': float(top.mean()), 'accuracy': float(right.mean()),
                'calibration_error': float(np.mean([abs(top[b].mean() - right[b].mean()) for b in np.array_split(np.argsort(top, kind='stable'), 10)])),
                'share_at_60': float(sure.mean()), 'right_at_60': float(right[sure].mean())}
    grid, scaled, chosen = np.geomspace(.1, 30, 150), s.copy(), []
    for k in range(10):
        a, b = split(k); chosen.append(float(min(grid, key=lambda t: loss(t * s[a], truth[a])))); scaled[b] = chosen[-1] * s[b]
    p = G.softmax(s); surest = np.argsort(-G.softmax(scaled).max(1), kind='stable')[:round(.32 * len(s))]
    return {'as_given': stats(p), 'one_temperature': stats(G.softmax(scaled)), 'temperatures': chosen,
            'right_in_surest_32_percent': float((s.argmax(1) == truth)[surest].mean())}

def report():
    scores = {}
    for name in ('frozen', 'frozen_title'):
        if (RUNS / f'{name}.npy').exists(): scores[name] = np.load(RUNS / f'{name}.npy')
    for name in ('finetune', 'own'):
        if all((RUNS / f'{name}_{k}.npy').exists() for k in range(10)):
            scores[name] = np.zeros((len(rows), len(codes)))
            for k in range(10): scores[name][split(k)[1]] = np.load(RUNS / f'{name}_{k}.npy')
    ep = np.array([r['episode'] for r in rows]); rng = np.random.default_rng(7)
    draws = np.array([np.bincount(rng.integers(0, 243, 243), minlength=243) for _ in range(2000)])
    hit = {n: {'subcategory': s.argmax(1) == truth, 'category': cat_of[s.argmax(1)] == cat_of[truth]} for n, s in scores.items()}
    def f1(t, p): return float(np.mean([2 * ((t == c) & (p == c)).sum() / ((t == c).sum() + (p == c).sum()) for c in np.unique(t)]))
    size = np.bincount(ep - 1, minlength=243)
    ci = lambda v: np.percentile(draws @ np.bincount(ep - 1, weights=v.astype(float), minlength=243) / (draws @ size), [2.5, 97.5]).tolist()
    out = {'encoder': f'intfloat/multilingual-e5-base@{REVISION}', 'settings': {'tokens': TOKENS, 'epochs': EPOCHS, 'batch': BATCH, 'rate': RATE, 'seed': SEED}, 'models': {}, 'own_minus': {}}
    for n, s in scores.items():
        out['models'][n] = {**agreement(s, rows, codes), 'macro_f1_category': f1(cat_of[truth], cat_of[s.argmax(1)]), 'macro_f1_subcategory': f1(truth, s.argmax(1)), 'ci': {l: ci(hit[n][l]) for l in hit[n]}, 'confidence': confidence(s)}
        if n != 'own' and 'own' in scores: out['own_minus'][n] = {l: [float(hit['own'][l].mean() - hit[n][l].mean()), *ci(hit['own'][l].astype(float) - hit[n][l])] for l in hit[n]}
    if 'own' in scores and 'finetune' in scores:
        a, b = hit['own']['subcategory'], hit['finetune']['subcategory']
        out['right_together'] = {'both': float((a & b).mean()), 'own_only': float((a & ~b).mean()), 'finetune_only': float((~a & b).mean()), 'neither': float((~a & ~b).mean())}
    # The scores of every question, so that these figures can be recomputed without training again.
    np.savez_compressed(HERE / 'results/encoder_scores.npz', codes=np.array(codes), truth=truth, episode=ep, **{n: np.maximum(s, -1e4).astype(np.float32) for n, s in scores.items()})
    (HERE / 'results/encoder.json').write_text(json.dumps(out, indent=1)); print(json.dumps(out, indent=1))

if __name__ == '__main__':
    what = sys.argv[1]; ks = [int(k) for k in sys.argv[2].split(',')] if len(sys.argv) > 2 else range(10)
    if what == 'smoke': finetune([0], epochs=1, limit=64)
    else: {'embed': embed, 'frozen': frozen, 'report': report}[what]() if what in ('embed', 'frozen', 'report') else {'finetune': finetune, 'own': own}[what](ks)
