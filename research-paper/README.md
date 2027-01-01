# Research paper

Target journal: *Telematics and Informatics* (double-anonymised review; research papers of about 8,000 words). The earlier version for *Information Processing & Management* is in `ipm-version/`; it does not have the multilingual encoder results or the rerun of the time-alignment comparison. Submit to one journal at a time.

**Keep this folder out of the public GitHub repository until a decision.** Review is anonymous, and the repository carries the author's name.

| File | What it is |
| --- | --- |
| `manuscript.tex`, `references.bib`, `figures/` | The anonymised manuscript |
| `title-page.tex` | Author details, uploaded as a separate file |
| `highlights.docx` | Highlights, uploaded as a separate file |
| `author-biography.docx` | Biography template (100 words); a passport-type photograph goes with it |
| `annotation/` | Blind sheet of 300 questions for a second annotator, and the codebook |
| `transcript-check/` | 60 one-minute clips to type out by hand, and their English to rate |
| `analysis/` | Scripts and results behind the numbers and figures |

## Before submission

1. Fill in every red bracket in both `.tex` files.
2. Second annotator fills `main_subcategory` in `annotation/second_annotator.csv` without seeing the existing labels; then `python analysis/agreement.py` gives Cohen's kappa.
3. Optional: add a large language model to Table 2. The paper says that none was tested. Sending letters to an outside service would need the ethics decision first.
4. Type the clips in `transcript-check/1-transcribe.xlsx` (the first 20 or 40 are a fair sample too; the paper says 60). Then run `python analysis/transcript_accuracy.py`, answer the pairs it cannot settle in `3-same-word.xlsx`, rate the English in `2-rate-translation.xlsx` and run it again. That gives the figures for the red notes in section 3.2.
5. Get an ethics decision or exemption from the institution.
6. If possible, relabel a sample from the full answers without seeing titles: the current labels lean on titles, which limits what the paper can say about them.
7. Read every cited paper. Bibliographic details were checked, mostly against Crossref; the works were not read in full.

## Rerun the numbers

From the repository root (Python with numpy, scipy, scikit-learn and matplotlib):

```bash
python research-paper/analysis/corpus_analysis.py
python research-paper/analysis/social_analysis.py
for n in majority words nb lr svm; do python research-paper/analysis/baselines.py $n & done; wait
python research-paper/analysis/figures.py
```

The proposed model's figures come from `ganji-model/results.json` (strict test).

### Transcript check

`analysis/make_transcript_sheet.py draw` picked the clips by a systematic random draw: the 243 episodes laid end to end (375 hours) and one clip every 6.26 hours from a random start (seed 2026). They come from 60 different episodes, and long episodes were more likely to be picked. Each edge moved to the longest pause within four seconds. `sheets` writes the two workbooks and never overwrites them. `transcript-check/machine_text.json` holds the machine's version of every clip and of the minute on either side; reading it before typing would spoil the check.

`analysis/transcript_accuracy.py` gives the word error rate twice, because Roman Urdu has no standard spelling: with every difference counted, and with differences in spelling or spacing left out. It gives a range once ten clips are typed.

- **Times.** The script finds which stretch of the transcript the typed words belong to, so a clip may be typed from or to the wrong time, up to a minute off. Typing that goes further is flagged.
- **Spelling.** `transcript-check/3-same-word.xlsx` lists every pair of unlike words that met and what the script's rule made of it. The pairs it cannot settle come first, in yellow, for a yes or no, and an answer there overrules the rule.
- **Skipped words.** The script names places where the transcript has three or more words in a row that were not typed, so that they can be played again.
- **Urdu written in English.** In clip 2 the recogniser wrote an English translation where Urdu was spoken. These words count as errors. The script also reports how much Urdu speech was written this way, the error rate without it, and the share of English as typed and as transcribed. The 44.5% share of English in section 3.2 comes from the same transcript, so check it against these numbers.

The results are saved in `analysis/results/transcript_accuracy.json`. Clips 1 and 2 were the trial, and the script was changed after each (27 December 2026). It should now stay as it is, and section 3.2 says so; note any later change in both places. Tried on made-up typing:

- 1,550 planted errors in 12,469 words (12.4%) came back as 12.4%.
- With typing that began up to 55 seconds early or late and lasted 30 to 100 seconds, 1,022 planted errors in 13,745 words (7.4%) came back as 7.5%.
- Of 995 words swapped for a real word that looks alike, 2 went unnoticed.
- All 60 clips respelled the way clip 1 was typed, with no errors, gave 1.6%. Nearly all of it is 18 pairs that wait for a yes or no.
- With English passages put in place of 911 Urdu words in 33 clips, 841 were recognised as such, and none in the other 27 clips.

### Multilingual encoder

`analysis/encoder_baseline.py` tests multilingual-e5-base on the same ten groups of episodes. Every question's scores are saved in `analysis/results/encoder_scores.npz` and the summary in `encoder.json`. Training takes about four hours on an 8 GB laptop GPU, plus 50 minutes to retrain the proposed model for the paired comparison. The environment, the encoder and the finished folds are in `.cache/paper-baselines/`, which Git ignores. To set it up again:

```bash
python -m venv --system-site-packages .cache/paper-baselines/venv
P=.cache/paper-baselines/venv/Scripts/python
$P -m pip install torch==2.14.1 --index-url https://download.pytorch.org/whl/cu126
$P -m pip install transformers==5.27.1 safetensors==0.8.0 sentencepiece==0.2.3
$P -m pip install --no-deps --target .cache/paper-baselines/numpy-plain numpy==2.4.6
```

Put the encoder's files (revision in the script) in `.cache/paper-baselines/multilingual-e5-base/`, then:

```bash
E=research-paper/analysis/encoder_baseline.py
$P $E embed && $P $E frozen && $P $E finetune
PYTHONPATH=$PWD/.cache/paper-baselines/numpy-plain $P $E own   # Anaconda's numpy and PyTorch clash here
$P $E report
```

### Time alignment (Appendix B)

`analysis/alignment.py` trains the word vectors five times with and five times without the Roman Urdu subtitles, and sorts every question with each. The results, every run and the 41 mostly Roman Urdu titles are in `analysis/results/alignment.json`. Check that list of titles: a rule picked them, not a person. Training takes about 35 minutes on the same GPU. The test needs no GPU and took 18 minutes as two halves side by side (`test 0,1,2,3,4` and `test 5,6,7,8,9`). With the environment above:

```bash
A=research-paper/analysis/alignment.py
$P $A vectors 7,8,9,10,11
$P $A test && $P $A report
```

These figures replace the ones in `ganji-model/README.md` (45 titles), whose code and list of titles were not saved.
