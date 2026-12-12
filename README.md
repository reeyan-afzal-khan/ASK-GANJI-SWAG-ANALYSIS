# Ask Ganji Swag Analytics

<img src="docs/logo.png" alt="Ask Ganji Swag" width="150" align="left" hspace="20" />

An independent analysis of the viewer questions answered on the *Ask Ganji Swag* podcast: what people ask, how that changed over 245 episodes, and how each subject is answered.

**[Open the dashboard →](https://reeyan-afzal-khan.github.io/ASK-GANJI-SWAG-ANALYSIS/)**

[Workflow guide](docs/workflow.md) · [Episode index](docs/episode-index.md) · [App guide](app/README.md) · [Ganji model](ganji-model/README.md) · [Reports](docs/reports.md)

<br clear="left" />

## Overview

| Part | What it is |
| --- | --- |
| Dashboard | A static analytics site: categories, trends, ages, places, answer lengths and a searchable profile of every question and episode. It plays nothing itself; every question links to its moment on YouTube. |
| Subtitles | Machine-made Roman Urdu (English kept as spoken) and English subtitles for every episode, used to compute the figures. |
| Ganji model | A small classifier, trained on this show alone, that sorts each question into one of 10 categories and 60 subcategories. |

## Repository layout

| Folder | Contents |
| --- | --- |
| `app/` | The dashboard and its generated data |
| `transcripts-urdu-roman/`, `transcripts-english/` | Subtitles, one SRT per episode |
| `ganji-model/` | The question classifier |
| `scripts/` | `add-episode.sh` and pipeline steps 01–08 |
| `docs/` | Guides, the episode index and the logo |
| `.cache/` | Models, caches and reports (not in Git) |

## Getting started

Requires Windows with WSL2 (Ubuntu) and an NVIDIA GPU for transcription; the dashboard itself needs only Python. Open Ubuntu in the project folder with `wsl -d Ubuntu -u root` from PowerShell, then:

```bash
bash scripts/01-setup/run.sh          # once: tools, Python environments and models (about 12 GB)
bash app/run.sh --serve               # rebuild the data and preview at http://localhost:8765/
```

On Windows without WSL, `python app\tools\build_data.py --serve` previews the dashboard.

## Adding an episode

```bash
bash scripts/add-episode.sh EPISODE_NUMBER "https://www.youtube.com/watch?v=VIDEO_ID"
```

Replace `EPISODE_NUMBER` with the number after # in the video's YouTube title. The script downloads the audio and the video's chapters, transcribes on the GPU, writes the Roman Urdu and English subtitles, validates them, deletes the audio, labels the new questions and rebuilds the dashboard. Each long GPU step shows a live line with its progress, the time left and the time so far; while that clock moves, the step is still running. It resumes where it stopped when run again. A video often has no chapters on the day it comes out; then the script ends by saying the episode has no questions yet, and the same command run again later adds them. To review the model's labels and teach it your corrections:

```bash
bash ganji-model/run.sh label --review --episodes EPISODE_NUMBER
bash ganji-model/run.sh finetune
```

| Step | Purpose |
| --- | --- |
| 01 setup | Install tools, environments and models; `check` reports what is missing |
| 02 download-model | Fetch the speech and romanisation models |
| 03 download-audio | Fetch an episode's audio and questions |
| 04 transcribe | Speech to Urdu text (CrisperWhisper, GPU) |
| 05 romanize | Urdu script to Roman Urdu |
| 06 format | Even subtitle timing; `--translate` for English (GPU) |
| 07 validate | Check every subtitle file |
| 08 test | Run the test suite |

Any step can be rerun on its own with `bash scripts/NN-name/run.sh` (`--help` lists its options). Settings, the next episode number and troubleshooting are in the [workflow guide](docs/workflow.md).

## The Ganji model

The model reads each question and its answer in English and predicts a subcategory with a confidence score. It was trained only on this show's subtitles and hand-checked labels.

| Held-out episodes | Category | Subcategory |
| --- | --- | --- |
| Word-count baseline | 71.2% | 46.6% |
| Ganji model | 73.5% | 51.1% |

## Acknowledgements

- [CrisperWhisper](https://github.com/nyrahealth/CrisperWhisper) and its [2.0 Large model](https://huggingface.co/nyralabs/CrisperWhisper2.0_large), for speech recognition
- [m2m100 Urdu-to-Roman model](https://huggingface.co/Mavkif/m2m100_rup_ur_to_rur), for romanisation
- Episode links and question titles from the show's own YouTube chapters, listed in the [episode index](docs/episode-index.md)

## Legal notice

**No affiliation.** Ask Ganji Swag Analytics is an unofficial, non-commercial fan project. It is not produced, endorsed or sponsored by *Ask Ganji Swag*, its hosts or anyone involved in the show.

**Ownership.** The show's name, logo, episodes and spoken content belong to their respective owners. The models listed above belong to their authors and are used under their own licences. Nothing in this repository grants any right to that content.

**What is published.**

- **No audio or video.** Audio is downloaded only to be transcribed locally and is deleted once its subtitles exist. None is stored here or served by the site.
- **No playback.** The site embeds no player. Each question and episode links to the original video on YouTube, where it opens in a new tab.
- **Subtitles.** The machine-made subtitles in this repository are kept for research and accessibility. The site does not serve them; it shows only the first few lines of each answer, and links to the video for the rest.
- **Analysis.** The categories, statistics, charts and the Ganji model are this project's own work.

**Purpose.** The project is intended as fair use and fair dealing for research, commentary and accessibility. It is transformative, credits the creators, directs viewers to the original videos rather than replacing them, and earns nothing: no advertising, sign-ups or payments.

**Privacy.** Viewer letters are as the show broadcast them; the project adds no personal details and does not try to identify anyone. The site sets no cookies, makes no third-party requests and keeps only its display settings in the browser.

**No warranty.** Transcripts, translations, categories and figures are produced automatically and may contain errors. Everything is provided "as is", without warranty of any kind, and is not advice of any sort.

**Requests and removal.** Rights holders or anyone named in the content can [open an issue](https://github.com/reeyan-afzal-khan/ASK-GANJI-SWAG-ANALYSIS/issues) to request a correction or removal. Valid requests will be acted on promptly.
