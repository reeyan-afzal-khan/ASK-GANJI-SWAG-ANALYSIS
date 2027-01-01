"""Figures 1-3 and A1 of the paper, as vector PDFs with embedded fonts."""
import json
from pathlib import Path
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
import numpy as np
HERE = Path(__file__).resolve().parent
OUT = HERE.parent / 'figures'
plt.rcParams.update({'font.family': 'sans-serif', 'font.sans-serif': ['Arial', 'DejaVu Sans'], 'font.size': 8.5, 'pdf.fonttype': 42,
                     'axes.spines.top': False, 'axes.spines.right': False, 'axes.edgecolor': '#8a8983', 'text.color': '#1f1f1d', 'axes.labelcolor': '#52514e', 'xtick.color': '#52514e', 'ytick.color': '#52514e'})
BLUE, GRAY = '#2a78d6', '#8a8983'

fig, ax = plt.subplots(figsize=(6.9, 2.75)); ax.set_xlim(0, 100); ax.set_ylim(0, 42); ax.axis('off')
def box(x, y, w, h, t, fill='#ffffff'):
    ax.add_patch(matplotlib.patches.FancyBboxPatch((x, y), w, h, boxstyle='round,pad=0,rounding_size=1.2', fc=fill, ec='#52514e', lw=.8))
    ax.text(x + w / 2, y + h / 2, t, ha='center', va='center', fontsize=7.8, linespacing=1.35)
def arrow(a, b): ax.annotate('', b, a, arrowprops={'arrowstyle': '-|>', 'color': '#52514e', 'lw': .9, 'shrinkA': 1, 'shrinkB': 1})
box(0, 15, 14, 12, 'Audio\n243 episodes')
box(20, 28, 21, 12, 'Verbatim transcription\n(Urdu + Latin script)'); box(47, 28, 19, 12, 'Romanisation\n(Roman Urdu)')
box(20, 15, 21, 12, 'Speech translation\n(English)'); box(20, 2, 21, 12, 'Chapter markers\n(1,432 questions)')
box(47, 2, 19, 12, 'Labels\n(11 categories,\n61 subcategories)')
box(72, 21.5, 28, 12, 'Time-aligned word vectors\n(shared 10 s slices)', '#e8f0fb'); box(72, 4, 28, 12, 'Evidence-weighted\nprofile classifier', '#e8f0fb')
arrow((14, 23), (20, 34)); arrow((14, 21), (20, 21)); arrow((41, 34), (47, 34)); arrow((66, 33), (72, 29))
arrow((41, 22.5), (72, 25)); arrow((41, 19), (72, 13)); arrow((41, 8), (47, 8)); arrow((66, 8), (72, 9)); arrow((86, 21.5), (86, 16))
fig.savefig(OUT / 'Figure_A1.pdf', bbox_inches='tight'); plt.close(fig)

fig, ax = plt.subplots(figsize=(6.9, 2.3)); ax.set_xlim(0, 100); ax.set_ylim(0, 34); ax.axis('off')
steps = [('Audience', 'A viewer writes\na letter', 'Not observed:\nletters never read out'), ('Selection', 'The host chooses\nwhat is heard', '1,432 questions,\n61 subjects'),
         ('Framing', 'The question gets\na title', 'Chapter titles name\neach question'), ('Response', 'The host answers\nat length', 'Subject explains 4%\nof answer length'),
         ('Archive', 'Public, lasting,\nsearchable', 'Indexing: value\nand privacy cost')]
for i, (head, does, shows) in enumerate(steps):
    x = i * 20.6
    box(x, 14, 17.4, 16, '', '#e8f0fb' if head in ('Selection', 'Framing', 'Response') else '#ffffff')
    ax.text(x + 8.7, 26, head, ha='center', va='center', fontsize=8.8, fontweight='bold'); ax.text(x + 8.7, 19.3, does, ha='center', va='center', fontsize=7.4, linespacing=1.35)
    ax.text(x + 8.7, 6.5, shows, ha='center', va='center', fontsize=7.2, color='#52514e', linespacing=1.35)
    if i: arrow((x - 3.2, 22), (x, 22))
fig.savefig(OUT / 'Figure_1.pdf', bbox_inches='tight'); plt.close(fig)

c = json.loads((HERE / 'results/corpus.json').read_text(encoding='utf-8'))
names = {'love': 'Love & Marriage', 'family': 'Family & Friends', 'society': 'Society & Culture', 'mind': 'Mental Health & Self', 'abroad': 'Migration & Abroad', 'career': 'Career & Work', 'money': 'Money & Business', 'health': 'Health & Daily Life', 'edu': 'Education'}
fig, axes = plt.subplots(3, 3, figsize=(6.9, 4.5), sharex=True, sharey=True)
for ax, (k, name) in zip(axes.flat, names.items()):
    t = c['trend_viewer'][k]; y = [100 * v for v in t['blocks']]; color = BLUE if t['q'] < .05 else GRAY
    ax.plot(range(4), y, color=color, lw=1.8, marker='o', ms=4.5); ax.set_title(name, loc='left', fontsize=8.5, color='#1f1f1d')
    for i in (0, 3): ax.annotate(f'{y[i]:.1f}', (i, y[i]), xytext=(0, 6), textcoords='offset points', ha='center', fontsize=7.5)
    ax.set_ylim(0, 38); ax.set_xlim(-.35, 3.35); ax.set_yticks([0, 10, 20, 30]); ax.grid(axis='y', color='#e4e3dd', lw=.6); ax.set_axisbelow(True)
    ax.set_xticks(range(4), [f'{a}–{b}' for a, b, _ in c['block_episodes']], fontsize=7)
fig.supylabel('Share of viewer questions (%)', fontsize=8.5, color='#52514e'); fig.supxlabel('Episodes', fontsize=8.5, color='#52514e')
fig.tight_layout(); fig.savefig(OUT / 'Figure_2.pdf'); plt.close(fig)

bands = json.loads((HERE.parents[1] / 'ganji-model/results.json').read_text())['strict']['calibration']['bands']
fig, ax = plt.subplots(figsize=(4.4, 3))
for i, b in enumerate(bands):
    n, p, z = b['questions'], b['right'], 1.96
    mid = (p + z * z / 2 / n) / (1 + z * z / n); half = z * np.sqrt(p * (1 - p) / n + z * z / 4 / n / n) / (1 + z * z / n)
    ax.fill_between([i - .36, i + .36], 100 * b['from'], 100 * b['to'], color='#e4e3dd', lw=0, label='Stated probability band' if not i else None)
    ax.errorbar(i, 100 * p, yerr=[[100 * (p - mid + half)], [100 * (mid + half - p)]], color=BLUE, marker='o', ms=5, lw=1.4, capsize=2.5, label='Observed accuracy (95% interval)' if not i else None)
ax.set_xticks(range(len(bands)), [f"{100*b['from']:.0f}–{100*b['to']:.0f}\nn={b['questions']}" for b in bands], fontsize=7)
ax.set_ylim(0, 100); ax.set_ylabel('Subcategory accuracy (%)'); ax.set_xlabel('Probability of the top prediction (%)'); ax.legend(frameon=False, fontsize=7.5, loc='upper left')
fig.tight_layout(); fig.savefig(OUT / 'Figure_3.pdf'); plt.close(fig)
