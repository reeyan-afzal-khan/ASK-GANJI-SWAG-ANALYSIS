# Workflow and operational notes

## Adding an episode

`bash scripts/add-episode.sh NUMBER VIDEO_URL` imports a new episode using its direct YouTube URL. NUMBER is the one after # in the video's YouTube title. If it is not a number, such as a placeholder copied as it is, or the URL comes alone, the script stops before downloading and names the next free number. That is one more than the highest already in the index, the subtitles, local audio or download metadata:

```bash
next_episode=$(
  {
    sed -nE 's@^<summary><strong>Episode ([0-9]+)</strong></summary>$@\1@p' docs/episode-index.md
    printf '%s\n' episode_*.mp3 transcripts-{urdu-roman,english}/episode_*.srt \
      .cache/downloads/episode_*.info.json |
      sed -nE 's@^(.*/)?episode_([0-9]+)\.(mp3|srt|info\.json)$@\2@p'
  } | awk '$1 + 0 > latest { latest = $1 + 0 } END { print latest + 1 }'
)
bash scripts/add-episode.sh "$next_episode" "https://www.youtube.com/watch?v=VIDEO_ID"
```

From PowerShell, `wsl -d Ubuntu -u root -- bash scripts/add-episode.sh NUMBER "VIDEO_URL"` does the same. The script runs these steps in order.

| Part | Command | Writes |
| --- | --- | --- |
| Download | `bash scripts/03-download-audio/run.sh NUMBER VIDEO_URL` | `episode_NNN.mp3` in the root folder, `docs/episode-index.md` |
| Transcribe | `bash scripts/04-transcribe/run.sh` | `.cache/transcripts-urdu/` |
| Roman Urdu | `bash scripts/05-romanize/run.sh` | `transcripts-urdu-roman/` |
| Word timing, missed speech and decoding loops | `bash scripts/06-format/run.sh --fill --loops --no-pace`, then `bash scripts/05-romanize/run.sh --alignment` | `.cache/alignment/` |
| Even timing | `bash scripts/06-format/run.sh --skip-align` | `transcripts-urdu-roman/` |
| English | `bash scripts/06-format/run.sh --translate` | `transcripts-english/` |
| Check | `bash scripts/07-validate/run.sh` | `.cache/reports/validation.json` |
| Delete the audio | `scripts/add-episode.sh` itself | Removes `episode_NNN.mp3` once both subtitles pass the check |
| Categories | `bash ganji-model/run.sh label` | `app/tools/question_labels.json`, `ganji-model/unreviewed.json` |
| App | `bash app/run.sh` | `app/data/` |

A new episode's audio waits in the root folder as `episode_NNN.mp3`, where NNN is its episode number. Each step skips finished work. After the Roman Urdu and English subtitles pass validation, the script removes the local audio. Later steps use the subtitles and `.cache/alignment/`. The import command reuses audio already saved under that name. Run `bash scripts/add-episode.sh` to resume all pending local audio or pass `--episodes` with a comma-separated list to choose which episodes to process.

Each long GPU pass shows one live line in the terminal: transcription, word timing, the missed-speech check, missed speech, decoding loops and English. The line gives the share of the episode's audio done, the time left at the speed so far, the time since the pass began and, in word timing and English, the latest words it reached. It is redrawn every second, so a moving clock means the pass is still running even when the share stays put during one long batch. Other messages print above it. When the output goes to a file or a pipe instead of a terminal, the same line is printed in full every five minutes.

## Data flow

`scripts/03-download-audio/run.sh` → `episode_NNN.mp3` → `scripts/04-transcribe/run.sh` → `.cache/transcripts-urdu/` → `scripts/05-romanize/run.sh` → `transcripts-urdu-roman/` → `scripts/07-validate/run.sh`

`transcripts-urdu-roman/` + `docs/episode-index.md` → `app/run.sh` → `app/data/` → `app/index.html`

`episode_NNN.mp3` + `transcripts-urdu-roman/` → `scripts/06-format/run.sh --translate` → `transcripts-english/`, which the app's transcript can switch to.

`episode_NNN.mp3` + `.cache/transcripts-urdu/` + `transcripts-urdu-roman/` → `scripts/06-format/run.sh` → `.cache/alignment/` → evenly paced `transcripts-urdu-roman/`

`transcripts-urdu-roman/` + `transcripts-english/` + `docs/episode-index.md` + the labels checked by hand → `ganji-model/run.sh pretrain`, `train` → `ganji-model/weights/` → `ganji-model/run.sh label` → the labels of new episodes

The original transcription, in Urdu script, is a working file: `.cache/transcripts-urdu/` holds the SRTs of episodes made since it moved there, outside Git. `.cache/alignment/` also holds their words, so each later step works with or without the SRT. Episodes 1–242 have no SRT there; theirs are in the Git history as `urdu_transcript_crisper/` (commit `91c2afd`). Once an episode's subtitles are final, both may be deleted: the episode is then finished for good. Validation still checks its numbering, timing, single lines and Latin letters, pacing leaves it as it is, and the app hides its English/Urdu view (which needs the original for every episode). Its Urdu script cannot be rebuilt exactly from the Roman Urdu, which no longer tells apart letters such as س ص ث; the original or a new transcription from the audio can.

Run scripts with Bash in Ubuntu/WSL2. Each resolves the repository root from its own location, so it also works when invoked by absolute path from another directory. Paths with spaces are quoted. Each numbered folder under `scripts/` contains its `run.sh` command and step-specific helpers or settings. `scripts/.shared/` contains the shell environment helper, repository paths, subtitle parser and the management code shared by formatting, validation and tests. Run step 01 once (it runs step 02 too), then `scripts/add-episode.sh` for each new episode; hints in error messages name commands that work from the folder you ran them in; step 08 runs code tests. The analytics app in `app/` is rebuilt with `bash app/run.sh`; it takes no lock because it only reads subtitles and writes `app/data/`. Runtime files are kept in the ignored `.cache/` folder. The shared `.ct2-batch.lock` prevents overlapping download, setup, transcription, romanization and formatting commands. Do not remove a lock to bypass a running process.

## Commands

Every entry point takes `--help`. `scripts/.shared/common.sh` and the Python files are helpers, not workflow steps.

| Command | Purpose |
| --- | --- |
| `bash scripts/add-episode.sh NUMBER VIDEO_URL` | Import the supplied episode, from download to the app |
| `bash scripts/add-episode.sh [--episodes 243,244]` | Process pending local audio |
| `bash scripts/01-setup/run.sh [check\|download\|transcription\|roman\|models]` | Everything at once with no argument: ffmpeg, yt-dlp, the Linux environments and the models; `check` only reports what is missing |
| `bash scripts/02-download-model/run.sh [all\|roman\|crisper]` | Fetch the pinned Roman Urdu model and CrisperWhisper 2.0 Large, skipping what is already there |
| `bash scripts/03-download-audio/run.sh NUMBER VIDEO_URL` | Download the supplied video and add its questions to the index |
| `bash scripts/04-transcribe/run.sh` | Transcribe MP3 episodes that have no subtitles yet |
| `bash scripts/05-romanize/run.sh` | Convert missing outputs to single-line Roman Urdu |
| `bash scripts/06-format/run.sh` | Time every word on the GPU and re-pace the Roman cues evenly, after backing up changed files |
| `bash scripts/06-format/run.sh --translate` | English subtitles from the audio (GPU) |
| `bash scripts/07-validate/run.sh` | Check script, structure, timing and English preservation |
| `bash scripts/08-test/run.sh` | Run the code tests, including the app's |
| `bash ganji-model/run.sh label` | Sort the questions of new episodes with the Ganji model; also `predict`, `finetune`, `train`, `pretrain` and `evaluate`, see [its guide](../ganji-model/README.md) |

### Download

```bash
bash scripts/03-download-audio/run.sh EPISODE_NUMBER "https://www.youtube.com/watch?v=VIDEO_ID"
```

For a new import, [find the next episode number](#adding-an-episode).

The supplied episode number stays tied to the YouTube video ID. The command checks the episode index and the cached download metadata before using that number. yt-dlp stores metadata and any unfinished download in `.cache/downloads/`. Completed audio moves to the root folder. The command uses audio already there and reads only the chapters for an episode that already has both subtitles.

The video's chapters become direct, timestamped links in `docs/episode-index.md`. If chapters are missing, the command uses timestamps in the video description. It skips intro and outro chapters and uses the name Youtube Comments for the comments chapter. It preserves existing blocks, including hand edits. If the video has no chapter timestamps yet, as is common on the day it comes out, the episode gets no questions and the command says so again in its last lines; retry later with the same episode number and URL.

### Transcription

```bash
bash scripts/04-transcribe/run.sh --episodes 123,163,183
FIRST_EPISODE=240 LAST_EPISODE=242 bash scripts/04-transcribe/run.sh
# The first 20 seconds only, without writing an SRT.
bash scripts/04-transcribe/run.sh --smoke-test 48

# Keep a log.
mkdir -p .cache/logs
set -o pipefail
bash scripts/04-transcribe/run.sh 2>&1 | tee .cache/logs/transcribe.log
```

Normal transcription starts at episode 1, stops at the highest MP3 number in the root folder and skips episodes that already have an original SRT or Roman subtitles. `--force` transcribes the chosen episodes again.

### Roman Urdu

```bash
# Regenerate one existing Roman file; the old one is backed up first.
bash scripts/05-romanize/run.sh --episodes 243 --overwrite
# Use only the glossary and cached candidates; no GPU generation.
bash scripts/05-romanize/run.sh --episodes 243 --cached-only
```

New Roman output is already single-line; an editor or player may still wrap a long line on screen. A Roman file regenerated after pacing returns to the original cue timing: run step 06 again to re-pace it from the cache.

### Pacing, missed speech and decoding loops

```bash
# What pacing would change, without the GPU or writing files.
bash scripts/06-format/run.sh --check
# Align only episodes 243 and 244 on the GPU, then pace them.
bash scripts/06-format/run.sh --episodes 243,244
# Re-pace from the cached alignment, e.g. after hand edits or tuning pacing.py; no GPU.
bash scripts/06-format/run.sh --skip-align

# Missed speech: transcribe only the uncovered stretches, romanise them, pace them in.
bash scripts/06-format/run.sh --fill
bash scripts/05-romanize/run.sh --alignment   # on Windows: python scripts\05-romanize\romanize.py --alignment
bash scripts/06-format/run.sh --skip-align

# Decoding loops: transcribe each loop's stretch again, romanise, pace in the confirmed replacements.
bash scripts/06-format/run.sh --loops
bash scripts/05-romanize/run.sh --alignment
bash scripts/06-format/run.sh --skip-align
```

Word alignment runs at about 75× real time on a laptop RTX 4060, around five hours for all 371 hours of audio, and later runs only align new or changed episodes. Paced cues are single lines of at most 42 characters, about seven words, that never span a pause of 1.5 s; changed files are backed up to `.cache/backups/` first. Hand corrections in `transcripts-urdu-roman/` are kept: a corrected word takes the timing of the word it replaced. The audio check, `.cache/reports/audio_check.json` (Roman Urdu), lists possible missed passages, unlikely cues, repeated words and every decoding loop's status; it changes nothing by itself, and only `--fill` and `--loops` act on it. Pacing, `--fill` and `--loops` read the alignment cache, so they work without the original SRT. Only aligning again needs it: for an old episode, restore `urdu_transcript_crisper/episode_NNN.srt` from commit `91c2afd` into `.cache/transcripts-urdu/`. Aligning, `--fill`, `--loops` and `--translate` also listen to the audio, so for an episode whose audio was deleted, save it in the root folder as `episode_NNN.mp3` again first.

### English

```bash
# Translate episodes not translated yet (GPU); --episodes picks some, --force-align translates them again.
bash scripts/06-format/run.sh --translate
# Translate again only the windows of existing English files that need it (GPU).
bash scripts/06-format/run.sh --translate --repair
```

## Validation

Validation checks that every source episode has a corresponding Roman output, each cue contains one text line, cue IDs and timestamps match, non-Latin letters are absent, and existing English text is retained. It writes `.cache/reports/validation.json` and exits nonzero on failure; `--episodes` limits it to selected episodes. An episode with no original kept (neither its SRT nor its alignment cache) is counted as such and checked for everything that needs no original: consecutive cue numbers, no overlaps, one line per cue and Latin letters only.

Roman files paced by step 06 no longer share the source's cue timings, so for them validation checks instead that cues are numbered consecutively, never overlap and stay within the source's time (widened by passages added for missed speech, which include intros and outros the original run skipped), and that every English word survives in order. The exceptions are stitching duplicates and decoding loops, which pacing may leave out; both are found from the original transcript alone, so this check works without the cache. While the alignment cache is present, words that differ from it are listed as hand corrections: a warning, not an error. For an episode without its original SRT, the original cues come from the alignment cache, which holds them word for word, and every episode with either one must have its Roman file. When `transcripts-english/` exists, each of its files must belong to a Roman file and be numbered in order, one line per cue, without overlaps.

Romanization preserves the source transcript rather than correcting it against the recording. Per-run hashes and review queues are saved under `.cache/reports/romanization/`. A successful structural check is not a transcription accuracy score.

## Settings

| Setting | Default / behaviour |
| --- | --- |
| `GANJI_PYTHON` | Override the interpreter used by a shell entry point |
| `CRISPER_PYTHON` | Transcription-specific override, kept for the previous workflow |
| `CRISPER_MODEL` | `large`, or the legacy local `CrisperWhisper2_Large/` folder when present |
| `EPISODES` | Comma-separated transcription episode numbers |
| `FIRST_EPISODE` / `LAST_EPISODE` | Transcription range; defaults to 1 / highest MP3 in the root folder |
| `scripts/05-romanize/roman_glossary.json` | Reviewed Urdu → Roman spelling overrides |
| `scripts/02-download-model/roman_model.json` | Pinned model and tokenizer revisions |
| `app/tools/question_labels.json` | The subcategory of every indexed question, one line per episode |
| `ganji-model/unreviewed.json` | Episodes whose labels are the Ganji model's guesses, until someone checks them |
| `app/tools/config.json` | Analytics app categories, subcategories, fallback keywords, places and stopwords |
| `app/skins/*.json` | Analytics app colours: the first light and first dark skin become `app/assets/theme.css` |

Romanization, formatting and validation also accept `--episodes`. Use `--source`, `--output` or `--directory` as their `--help` shows for other folders. `bash app/run.sh` also accepts `--index`, `--serve`, `--skip-build`, `--host` and `--port`.

## Setup on a new machine

Use Ubuntu/WSL2 with an NVIDIA GPU and a CUDA-compatible Windows driver. One command sets up everything; the first run downloads about 12 GB, and running it again skips what is done:

```bash
bash scripts/01-setup/run.sh
bash scripts/01-setup/run.sh check   # reports what is missing, installs nothing
```

In order, setup:

1. installs `ffmpeg` and `python3-venv` with apt if they are missing (with `sudo` unless you are root);
2. creates the download environment, `~/.venvs/yt-dlp`, with yt-dlp and Deno, the JavaScript runtime yt-dlp needs for YouTube's challenges. They are not pinned, because yt-dlp has to keep up with YouTube: every setup run updates them, and `bash scripts/01-setup/run.sh download` does only that, for when downloads start failing;
3. creates the transcription environment, `~/.venvs/ask-ganji-ct2`, with Python 3.12, CUDA torch and the pinned CrisperWhisper stack;
4. creates the Romanization environment, `~/.venvs/ask-ganji-roman`, which the Ganji model also uses;
5. runs step 02: the pinned Roman Urdu model into `.cache/roman-model/`, and CrisperWhisper 2.0 Large into the Hugging Face cache, converted once for CTranslate2 into `~/.cache/crisperwhisper/`. Transcription would fetch CrisperWhisper on its first run anyway, but English translation only looks for it in the cache.

Setup stamps each Python environment with its requirements once `pip check` passes, and skips an environment whose stamp still matches; after the requirements change, the next run installs them again. `bash scripts/add-episode.sh` runs the same check before it starts, and offers to run setup when something is missing. The environments live under the home folder of the user who runs setup, so run the pipeline as that same user (the README opens Ubuntu as root). Transcription and Romanization use separate environments to protect the Crisper CT2 fork. Models, caches, reports, backups, logs, local environments, audio and video, model weights and archives are excluded from Git by folder and file type; subtitles, source code and the spelling glossary stay under version control.

## Transcription

The original CrisperWhisper 2.0 Large/CT2 workflow is now in `scripts/04-transcribe/transcribe.py`. CUDA float16, verbatim mode, word timestamps, continuation, retry profiles and the decoder guard are retained. The default episode range now begins at 1 and ends at the highest MP3 number in the root folder. Existing nonempty SRTs skip; they are not proof of transcription accuracy.

The decoder guard reserves space inside Whisper's 448-position decoder. Normal decoding uses four context words and 256 generated tokens, with smaller profiles for recognized decoder-limit failures. An interrupted episode is restarted on the next run; already completed episodes remain intact. SRT files are published atomically after an episode completes. Audio is staged in Linux temporary storage for decoding.

To retry a bad original, run `scripts/04-transcribe/run.sh --episodes NUMBER --force`. The Roman output is preserved unless `scripts/05-romanize/run.sh --episodes NUMBER --overwrite` is requested, which backs up the old Roman file first. After that, `scripts/06-format/run.sh --episodes NUMBER` aligns and paces it again.

## Roman Urdu

Romanization now reads the live source directory. It no longer requires the old 242-episode backup ZIP or a fixed episode count. The spelling glossary is `scripts/05-romanize/roman_glossary.json`; edit this JSON rather than the historical text glossary. Model revisions are pinned in `scripts/02-download-model/roman_model.json`. The model download is a separate, explicit command.

The conversion order is: reviewed spelling → cached model candidates checked for consonant agreement → conservative fallback with a review entry. Arabic ligatures and presentation forms, such as the blessing ﷺ written as one character, first become the ordinary words they stand for. Remaining scripts are romanized locally. Existing English and Roman text remain intact, including their earlier spelling variations. Urdu punctuation and digits are normalized. Output has one text line per cue; timestamps and cue IDs are retained.

This is script conversion, not an audio-corrected transcript. Ambiguous vowels, names, malformed words and inherited recognition errors need review. Some source files contain the replacement character `�`; validation reports it without inventing missing content. Validation checks structure and preservation, not linguistic accuracy or audio alignment. Screen wrapping in an editor/player is independent of the single physical text line in each SRT block.

New vocabulary requires the local CUDA model. `--cached-only` uses existing model candidates and the glossary without GPU generation; it fails clearly if a necessary word is missing. The append-only candidate cache lives in `.cache/roman_candidates.jsonl`. Do not delete it unless you intend to regenerate candidates.

## Word timing and even pacing

`scripts/06-format/align.py` runs in the transcription environment (`~/.venvs/ask-ganji-ct2`) and only reads the episode's audio, `.cache/transcripts-urdu/` and the Roman SRTs. It groups whole cues of the original SRT into windows of at most 29 seconds and 400 text tokens, without reaching into neighbouring cues, and replays each window's text through CrisperWhisper's decoder with the transcription prompt (verbatim mode, Urdu). The cross-attention of that single teacher-forced pass goes through CrisperWhisper's own Viterbi word timing (`extract_word_timings`), the same method it uses while transcribing. Each word is then kept inside its original cue, and the rare word the Viterbi cannot place shares the time of its neighbours. On sampled episodes the aligned cue edges agree with the original timings to a median of 0.01 s. The decoder's logits also give every word a log-probability, used as a confidence score. Stretches of six seconds or more that no cue covers are transcribed on their own (greedy, verbatim) so that possible missed speech can be listened to. MP3s are decoded a minute at a time through soxr's HQ resampler, bit-identical to CrisperWhisper's loader, so even the 5.6-hour episode needs about 1.3 GB of memory. The encoder dominates the cost (about 0.22 s per 30-second window on a laptop RTX 4060, already saturated at batch size one), so the mel spectrograms, Viterbi and decoding of the next episode run on worker threads.

The cache, `.cache/alignment/episode_NNN.json`, records the SHA-256 of the source SRT it was made from, and every original cue with its Urdu text, its Roman text and `[start, end, log-probability]` per word, plus the uncovered stretches with what the model heard in them. A cache whose source hash no longer matches is ignored, and that episode is aligned again; once the source SRT is gone, the cache is the record of it. Alignment needs the Roman file to still match the source cue for cue (as step 05 writes it); after pacing, the cache is the record of that pairing.

`scripts/.shared/pacing.py` (standard library) pairs each Roman word with its Urdu word, one to one in about 99% of cues; where one Urdu word became several Roman words, the identical Latin words of both anchor the pairing and the rest share the Urdu word's time by length. It then chooses the cue breaks for a whole episode by dynamic programming. A cue's cost grows with the square of its distance from 34 characters and with pauses longer than 0.6 s inside it, and it cannot exceed 42 characters (unless it is a single word) or span a pause of 1.5 s or more. A break's cost falls with sentence ends, commas and pauses over 0.2 s, and rises before closing words (hai, ko, se, hi), after lead-in words (the, aur, agar, ke) and inside compound postpositions (ke liye, se pehle). Each cue starts at its first word, lingers 0.3 s after its last word, stays up at least a second, closes gaps shorter than 0.6 s to two frames (80 ms), and never overlaps the next cue. Where the original timing squeezed words together, a cue is still held for 0.7 s and the next cue starts late to make room, never by more than 1.5 s. The words come from the Roman file as it is, so hand corrections survive: they are matched to the cached words with `difflib`, and edited runs take the time of the words they replaced. Stitching duplicates are left out: an original cue of four or more words lasting under 0.25 s (or under 0.08 s a word) whose words match a contiguous stretch of the 40 words before it with a `difflib` ratio of at least 0.75. The rule runs on the original Crisper cues, so validation can apply it without the cache and skips those cues when checking that every English word survives. `manage_subtitles.py format` writes the paced files after a verified ZIP backup and refuses if the result's words differ from the cache in any way; `review` writes the audio check to `.cache/reports/audio_check.json`. `align.py --fill` transcribes the uncovered stretches where that check heard at least three spoken words (not tags): each stretch, 0.15 s inside its neighbouring cues, goes through `CrisperWhisperModel.transcribe` with the transcription step's settings (verbatim, Urdu, word timestamps, continuation with four context words, the same decoder retry profiles, hallucination mitigation). A tag repeated three or more times keeps one copy and a word or phrase repeated five or more times keeps two; up to four words at either end that repeat the neighbouring cue's last or first words are dropped; and the passage is kept only if three spoken words remain. Episodes are decoded on three worker threads while the GPU transcribes. Each passage is stored in the cache under `supplements` with its gap, its text in the original script, per-word times, its Roman text (filled in by `romanize.py --alignment`) and an `applied` flag. Pacing inserts a romanised, unapplied passage as a block where its gap is, without reordering other words, and sets `applied` after the paced file is written; applied passages are then matched against the file like the original words, so they are never inserted twice and hand edits or deletions are respected. Passages without Roman text are skipped and reported. Validation widens the source's time span by the applied passages, since some are intros or outros the original run left out entirely.

`align.py --loops` deals with decoding loops, which `pacing.decoding_loops` finds in the original cues. A loop is every word inside a window of 40 words that uses at most 8 different words, or of 32 that uses at most 4. Case and punctuation are ignored, so words compare the same in either script, and runs that are mostly tags are skipped.

Each loop's stretch runs from the end of the last word before it to the start of the first word after it, using the aligned word times, and is transcribed again with the fill settings. The fresh transcription confirms the loop as a phantom only if it meets all three conditions:
- it has at least three spoken words;
- it has no loop of its own under the same rule;
- it contains the loop's most repeated phrase at most twice (that phrase is the run of up to eight words that covers most of the loop).

Each loop gets a record under `loops` in the cache. The record holds the loop's word range, the stretch, the decision and its reason, and the new passage with word times. It also holds the Roman text, added by `romanize.py --alignment`, and an `applied` flag.

For a confirmed loop, pacing removes the loop's words. That includes words at the loop's edges inside cues that are only partly looped; where the word counts differ, each Roman word is traced to its Urdu word by its share of the letters. Pacing also removes any `--fill` passage whose midpoint lies inside the stretch, and inserts the new passage once; after that, the passage is matched like the rest of the file. A loop that the fresh transcription repeats, or where it hears nothing, is kept.

Validation applies the same rule to the original SRT and skips loop words in its English check, so it needs no cache; when the cache is present, it checks the words exactly.

The report is Roman Urdu only: `romanize.py --alignment` passes every heard passage through the unchanged SRT conversion (as cues of a temporary file, so new words get model candidates on the GPU or glossary entries like any subtitle word) and stores the result as a fourth field of each gap in the cache; passages not romanised yet are listed by time and word count without their text.

## English translation

`scripts/06-format/translate.py` (`run.sh --translate`, in the transcription environment) translates speech to English with CrisperWhisper 2.0, the model that made the transcription. It loads `nyralabs/CrisperWhisper2.0_large` with transformers, from a Hugging Face cache (setup puts it there) or from `TRANSLATE_MODEL`, and runs Whisper's translate task (`<|ur|><|translate|>`) with timestamps. The model runs in float16, except the encoder's two input convolutions, which run in float32: on a Turing GPU (an NVIDIA T1000 with cuDNN 9.19), cuDNN's float16 kernel for the second one returns NaN for every window, which turned all the English into nonsense and then stopped the run on a CUDA assert. Windows hold whole Roman cues (at most 28 s, closed at any pause of 2 s, with 0.2 s of audio either side). A window under 4 s joins the window before it, or else the one after, if the two fit in 28 s: alone, a second of audio comes back as invented English ("Thank you very much." for "thoughts. So"). Windows holding only tags such as [UH] or [breath] are skipped. The rest are decoded greedily, eight at a time. As in Whisper, a window whose English compresses more than 2.4 times under zlib is decoded again at temperatures 0.2 and 0.4. That happens when the model, trained to transcribe verbatim, echoes a stutter ("over-over-over…"). Warmer tries were dropped: where every temperature failed, the warmest try was invented text.

English that still looks wrong gets further tries. A window is doubtful when it still repeats, or holds Urdu or Hindi letters (the model sometimes writes an Urdu phrase inside English speech in Urdu or Devanagari script), or is empty, or has under a third as many words as the window's spoken Roman words, tags not counted. That last one is how it looks when the model stops at a switch between Urdu and English and drops the rest. A doubtful window is translated again as pieces of whole cues of about 10 s, and a piece that is still doubtful as pieces of about 5 s. Pieces replace what they were cut from when they do better. A try that neither repeats nor leaves English beats one that does, whatever its length; after that, fewer doubts win, then more words. In the first full run, 1,088 of 50,422 windows were thin, 26 still repeating, 9 not English and 5 empty.

Two more habits of the model are cleaned up in every window. Whisper's stock phrases for unclear audio ("Thank you.", "Peace be upon you.", "Please like and share this video.", "Good bye.") are dropped where the Roman cues within four seconds hold nothing like them (shukriya, salaam, Allah hafiz, subscribe…). In the first full run, about 80 of some 600 such cues had nothing like them nearby, for example "Peace be upon you." in the middle of an answer. A sentence said four times or more in a row is kept once ("Good bye." thirty times). Said three times it stays, as people do say "It's okay" three times.

The timestamp tokens give groups of sentences. A group longer than 7 s is split between its sentences, and any sentence there of more than about 90 characters is cut at its commas. The parts share the group's spoken time, taken from the Roman cues inside it, in proportion to their length. A sentence that repeats the one before it is dropped, whatever its capitals and punctuation, and so is a fragment that two pieces both heard: of two cues in a row, the shorter goes when its words, four or more, run unbroken inside the other. Where two overlap, the earlier one ends sooner, so each still starts when it is spoken. `.cache/reports/translation.json` lists, per episode, the windows that still look doubtful after every try.

`--repair` (`run.sh --translate --repair`) reads the existing English files instead of starting over. It keeps the English of every window that is still a window under the current rules and is not doubtful, and translates the rest: windows joined by the four-second rule (their English is replaced whole) and doubtful windows (which go straight to the pieces). Run over the first full translation, it translated 274 joined windows and tried 1,682 windows or pieces again, keeping 1,677, in 43 minutes. Thin windows fell from 1,088 to 15, about 70,000 English words came back, and about 90 stock-phrase cues went; 7 windows stay doubtful, all short and thin. Validation checks that the English files are numbered in order, one line per cue, without overlaps.

The model was chosen side by side on episodes 2 and 3, read against the Roman text. Whisper large-v3 (CTranslate2) was tried decoded greedily (45× real time), with beam search (27×), and with the previous window's English as context, which once repeated one sentence for a whole window. CrisperWhisper gave the most complete English (0.92 English words per Roman word, against 0.84 for greedy Whisper) and the most faithful: it kept clauses and names the others dropped, and got idioms right ("taare tod ke laana"). With the fallback it runs at about 40× real time on a laptop RTX 4060, roughly nine and a half hours for all episodes.

## Analytics app

`app/tools/build_data.py` parses every Roman SRT with the shared subtitle parser, joins it to `docs/episode-index.md` by episode number, and writes `app/data/summary.js` (all aggregates), the only data file the app loads. The app is analytics only: it serves no transcripts and embeds no player, and links each question to its moment on YouTube instead.  It also turns the light and dark skins in `app/skins/` into `app/assets/theme.css`. Output is deterministic: unchanged files are not rewritten, and transcript files left by earlier builds are deleted. The data file is JavaScript that the page loads with script tags, so the app works from disk, from the preview server and on static hosts such as GitHub Pages. The YouTube video for each episode comes from its index links, and question timestamps come from their `t=` parameter. Each word is labelled English (Latin script in the original transcription) or Urdu (romanised), counted over the whole episode so it also works after the Roman cues are re-paced. Passages that step 06 added for missed speech are not in the original SRT, so when `.cache/alignment/` is present their Latin words count as English too. The same goes for passages that replaced decoding loops, while a missed-speech passage inside a replaced loop's stretch no longer counts. For an episode without its SRT in `.cache/transcripts-urdu/`, the original cues are read from `.cache/alignment/`, which holds them word for word. When `transcripts-english/` exists, the builder also reads it for each answer's opening in English; `meta.scripts` lists the languages the openings can switch between. Without the original SRTs or the cache, the app hides the language views.

Categories, subcategories, places and stopwords live in `app/tools/config.json`. Each question's subcategory comes from `app/tools/question_labels.json`, which holds one list per episode in index order; the first code is the main subcategory and any further codes are second subjects. The labels of episodes 1–243 were checked by hand from each title and, for vague titles, the opening of the answer. `bash ganji-model/run.sh label` adds new episodes (see below). If an episode is still missing from that file or its count no longer matches the index, its questions are placed by the category keyword lists instead (keywords ending in `*` match word endings; `weak` hints count half; `title_only` categories ignore the transcript), shown as "Not yet sorted", and listed in the build output and the app's data-quality table. Stated ages come from the title and the first 90 seconds of the answer, places from the title and the first 45 seconds; YouTube comment segments are skipped for both.

With `transcripts-english/`, the builder reads each episode's translation alongside the Roman SRT:

- **Ages.** `own_age` accepts only first-person ages from the translated first 90 seconds ("I am 24", "I'm a 24-year-old", "my age is twenty-one"), because the translated letter also gives other people's ages and past ones. It is used when the title and the Roman opening state none.
- **Places and openings.** Places and cities are searched in the translated first 45 seconds as well. Each question gets `excerptEn`, its English opening, and the keyword fallback reads the translated opening too.
- **Answer words.** `answer_words` counts the content words of each answer's translation, from its timestamp to the next question, comment segments included. It folds plurals into their more used form. It then compares each category, and each subcategory with at least 12 answers, against all other answers; Other is left out.
  - **Kept:** up to 12 words with a log-odds z-score of at least 1.96 (informative Dirichlet prior of 2,000 words; Monroe, Colaresi & Quinn 2008).
  - **Conditions:** each word must be used in at least four answers and a tenth of the subject's answers, and its share there must be at least 1.5 times its share elsewhere.
  - **Output:** `answerWords` stores each word with the answers using it in the subject, the answers using it elsewhere, and its uses.

The app draws the second subjects as Sankey diagrams. On the Categories page they run from each main category to the category of the second subject; on a category page, from each subcategory to the second subject's category, another subcategory of the same category, or none. Clicking a band lists its questions under the chart.

Category names are in title case (Love & Marriage). Subcategory names are in sentence case, except that the word after an ampersand is capitalised too (Rishtas & Proposals), so the two levels read apart.

### Sorting new questions

The [Ganji model](../ganji-model/README.md) gives every question in the index that has no label its best guess at a subcategory, and writes it to `app/tools/question_labels.json`. It never changes an episode that already has labels, and it notes its guesses in `ganji-model/unreviewed.json` until a person has checked them, so that it neither learns from its own guesses nor is marked by them. The app's data checks list those episodes.

```bash
# Sort every question without a label.
bash ganji-model/run.sh label
# Go through an episode's questions one by one, to keep or correct each label.
bash ganji-model/run.sh label --review --episodes 243
# Teach the model what you corrected.
bash ganji-model/run.sh finetune
```

Its guide covers how it works, how good it is and how to fine-tune it.

### Preview

`--serve` previews `app/` with a small standard-library web server that serves that folder only, as a static host would, with caching disabled so edits show on reload. Use `--host 0.0.0.0` only if you deliberately want other devices on your network to reach it.

## Environments and local files

| Component | Default location |
| --- | --- |
| Crisper/CT2 Linux environment | `~/.venvs/ask-ganji-ct2` |
| Romanization Linux environment, also used by the Ganji model | `~/.venvs/ask-ganji-roman` |
| yt-dlp and Deno | `~/.venvs/yt-dlp` |
| Original transcription | `.cache/transcripts-urdu/` |
| CUDA model and tokenizer | `.cache/roman-model/` |
| Original Crisper model caches | `~/.cache/huggingface/`, `~/.cache/crisperwhisper/` |
| Candidate cache | `.cache/roman_candidates.jsonl` |
| Preserved Windows helper dependencies | `.cache/windows-roman-dependencies/` |

The Windows helper directory is loaded only on Windows. Linux installs its own dependencies into its separate environment. Do not install upstream `ctranslate2` or `faster-whisper` over the Crisper-specific fork. Formatting and validation use only Python's standard library and do not require either model environment. The Ganji model's part of the tests needs numpy and torch, from the Romanization environment.

## Migration from earlier layouts

| Previous path | Current path |
| --- | --- |
| `run_urdu_batch_crisper_fixed.sh` | `scripts/04-transcribe/run.sh` |
| `setup_crisper_ct2.sh` | `scripts/01-setup/run.sh transcription` |
| `ct2_decoder_guard.py` | `scripts/04-transcribe/ct2_decoder_guard.py` |
| `requirements-ct2.txt` | `scripts/01-setup/requirements-transcription.txt` |
| `analysis/romanize_crisper.py` | `scripts/05-romanize/run.sh` / `scripts/05-romanize/romanize.py` |
| `analysis/validate_roman_output.py` | `scripts/07-validate/run.sh` |
| `analysis/roman_model/` | `.cache/roman-model/` |
| `analysis/roman_glossary.json` | `scripts/05-romanize/roman_glossary.json` |
| `YT_Questions_Timestamps.md` | `docs/episode-index.md` |
| `ask-ganji-swag-logo.png` | `docs/logo.png` |
| Historical analysis files | `.cache/reports/archive/2026-10-25/analysis/` |
| `urdu_transcript_crisper/`, `transcripts-urdu/` | `.cache/transcripts-urdu/` |
| `urdu_transcript_crisper_roman/` | `transcripts-urdu-roman/` |
| `english_transcript/` | `transcripts-english/` |
| `all_episodes/` | None: a new episode's audio waits in the root folder as `episode_NNN.mp3` until its subtitles are made |

The former `assets/`, `config/`, `requirements/`, `src/`, `tests/`, `models/` and `reports/` root folders have been consolidated.

The transcript folders keep their locations under the names above. User-deleted folders, including Whisper transcripts and old backups, have not been restored.

## Troubleshooting

| Symptom | Action |
| --- | --- |
| Setup is not finished, or something is missing | Run `bash scripts/01-setup/run.sh` in the same Linux user account; `bash scripts/01-setup/run.sh check` lists what is missing. |
| Setup was done, but as another Linux user | The check says which; open Ubuntu as that user (`wsl -d Ubuntu -u NAME`) or run setup again as yourself. |
| yt-dlp fails | Run `bash scripts/01-setup/run.sh download`, which updates yt-dlp and Deno. |
| `CrisperWhisper 2.0 not found` from the English step | Run `bash scripts/02-download-model/run.sh crisper`. |
| Episode number or video already indexed for another entry | Check the episode number and direct URL in `docs/episode-index.md` before retrying. |
| `episode N was downloaded from video X, not Y` | That number belongs to another download. Pick another number; if the earlier download was the mistake, delete `.cache/downloads/episode_N.info.json` and `episode_N.mp3` (and any subtitles made from it) first. |
| Episode has no chapters on YouTube yet | Run `bash scripts/add-episode.sh NUMBER VIDEO_URL` again later. If both subtitles are ready, it only reads the chapters. |
| A question is in the wrong category | `bash ganji-model/run.sh label --review --episodes NUMBER`, then `bash app/run.sh`. |
| No CUDA GPU | Check `nvidia-smi` in Windows and WSL. The installed Windows NVIDIA driver supplies WSL GPU support. |
| Missing local Roman model | Run `bash scripts/02-download-model/run.sh roman`. |
| Missing cached word | Omit `--cached-only` to generate candidates, or add a reviewed spelling to the glossary. |
| Existing output skipped | Use `--overwrite` only when you want to regenerate it; it is backed up first. |
| Validation warns about `�` | Listen to that moment in the episode's video; the missing character cannot be recovered by formatting. |
| `flock` unavailable | Use Ubuntu/WSL2 for mutating shell workflows. |
| Interrupted candidate cache line | Preserve the cache and repair its final incomplete JSON line before retrying. Completed entries remain reusable. |
