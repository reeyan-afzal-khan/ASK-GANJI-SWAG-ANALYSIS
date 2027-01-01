"""A blind sheet for a second annotator: 300 random questions with no labels shown, and the codebook."""
import csv, json, random, sys
from pathlib import Path
HERE = Path(__file__).resolve().parent; ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / 'ganji-model'))
from corpus import labelled_questions
target = HERE.parent / 'annotation'
if (target / 'second_annotator.csv').exists(): sys.exit('annotation/second_annotator.csv exists; not overwriting it')
rows = [r for r in labelled_questions(skip=set()) if r['episode'] <= 243]
with open(target / 'second_annotator.csv', 'w', newline='', encoding='utf-8-sig') as f:
    w = csv.writer(f); w.writerow(['episode', 'question', 'title', 'opening_english', 'main_subcategory', 'second_subcategory_optional', 'notes'])
    for r in sorted(random.Random(2026).sample(rows, 300), key=lambda r: (r['episode'], r['order'])):
        w.writerow([r['episode'], r['order'], r['title'], r['opening'][:900], '', '', ''])
config = json.loads((ROOT / 'app/tools/config.json').read_text(encoding='utf-8'))
with open(target / 'codebook.csv', 'w', newline='', encoding='utf-8-sig') as f:
    w = csv.writer(f); w.writerow(['code', 'category', 'subcategory', 'description'])
    for c in config['categories']:
        for s in c['subcategories']: w.writerow([s['id'], c['name'], s['name'], s['description']])
