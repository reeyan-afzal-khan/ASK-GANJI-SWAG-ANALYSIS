# Ask Ganji Swag — Transcripts and Analytics

<img src="docs/logo.png" alt="Ask Ganji Swag" width="170" align="left" hspace="20" />

**Subtitles and an analytics app for every episode of Ask Ganji Swag.**

**Roman Urdu subtitles**, with English kept as spoken<br>
**English subtitles**, translated from the audio<br>
**Analytics app** for all the viewed questions

**[Open the dashboard →](https://reeyan-afzal-khan.github.io/ASK-GANJI-SWAG-ANALYSIS/)**

[Workflow guide](docs/workflow.md) · [Episode index](docs/episode-index.md) · [Reports](docs/reports.md) · [App guide](app/README.md)

<br clear="left" />

## What's where

| Folder | Contents |
| --- | --- |
| `transcripts-urdu-roman/` | Roman Urdu subtitles, one line per cue |
| `transcripts-english/` | English subtitles |
| `app/` | The analytics app and its data |
| `ganji-model/` | The model that sorts questions into categories |
| `scripts/` | `add-episode.sh` and the pipeline, steps 01–08 |
| `docs/` | Guides, the episode index and the logo |
| `.cache/` | Models, caches and reports (not in Git) |

## Quick start

You need Windows with WSL2 (Ubuntu) and an NVIDIA GPU. In PowerShell, open Ubuntu in the project folder:

```powershell
cd "$HOME\Desktop\ASK-GANJI-SWAG-ANALYSIS"
wsl -d Ubuntu -u root
```

Ubuntu starts in the same folder. On a new machine, set up once (about 12 GB of downloads; safe to run again):

```bash
bash scripts/01-setup/run.sh         # tools, Python environments and models
bash scripts/01-setup/run.sh check   # what is still missing, if anything
```

Then:

```bash
bash scripts/add-episode.sh       # add the newest episode
bash app/run.sh --serve           # open the app at http://localhost:8765/
```

## Add a new episode

```bash
bash scripts/add-episode.sh
```

This takes the newest episode in the playlist all the way into the app. It needs the GPU. It checks setup first, and offers to run it if something is missing. If it stops, run it again: finished work is skipped. From PowerShell in the project folder, `wsl -d Ubuntu -u root -- bash scripts/add-episode.sh` does the same in one line.

| Part | What happens |
| --- | --- |
| Download | The audio into the root folder, and the questions from the video's chapters (or the timestamps in its description) into `docs/episode-index.md` |
| Subtitles | Urdu, then Roman Urdu with even timing, then English |
| Check | Validates the subtitles, then deletes the audio |
| Categories | The [Ganji model](ganji-model/README.md) sorts each question into a subcategory |
| App | Rebuilds `app/data/` |

A new episode's audio waits in the root folder as `episode_NNN.mp3`, where NNN is its episode number: one more than the newest file in `transcripts-urdu-roman/`. Once the episode has its Roman Urdu and English subtitles, the audio is deleted, and that episode is never made again.

Already have the audio? Save it in the root folder under that name and run the same command: it is used instead of a download. `bash scripts/add-episode.sh --episodes "new-episode-number"` does the same without looking at the playlist.

The categories are the model's best guesses. To check them one by one, then teach it your corrections:

```bash
bash ganji-model/run.sh label --review --episodes "new-episode-number"
bash ganji-model/run.sh finetune
bash app/run.sh
```

## Pipeline

| Step | What it does |
| --- | --- |
| 01 setup | Everything below needs, once: ffmpeg, yt-dlp, the Python environments and the models; `check` reports what is missing |
| 02 download-model | The Roman Urdu model and CrisperWhisper (setup runs it) |
| 03 download-audio | Newest playlist episode: audio and questions |
| 04 transcribe | Speech to text with CrisperWhisper (GPU) |
| 05 romanize | Urdu script to Roman Urdu |
| 06 format | Even subtitle timing; `--translate` for English (GPU) |
| 07 validate | Check the subtitles |
| 08 test | Run the tests |

`add-episode.sh` runs these for you; run one yourself only to redo that part, as `bash scripts/NN-name/run.sh`. Every step takes `--help`. Options, settings and setup on a new machine: [docs/workflow.md](docs/workflow.md).

## The Ganji model

[`ganji-model/`](ganji-model/README.md) is a trained model that sorts each question into a subcategory and says how sure it is. It decides on the whole question and answer, read in English, and learns from the data how to weigh the title against the rest. It learned from this show's own data alone: word vectors from the English subtitles, with Roman Urdu mapped onto them by time, then the hand-checked labels. Anyone can fine-tune it with more questions, or even new subcategories.

| Tested on episodes it had not seen | Category | Subcategory |
| --- | --- | --- |
| Word counts only | 71.2% | 46.6% |
| Ganji model | 73.5% | 51.1% |

```bash
bash ganji-model/run.sh predict "Should I move to Canada on a student visa?"
bash ganji-model/run.sh finetune --data my_questions.jsonl --save my-model
```

## The app

Plain HTML and JavaScript. Open `app/index.html`, or preview with `bash app/run.sh --serve`. The built-in player and the Ganji FM radio need the preview or the published site, because YouTube won't play inside a page opened from a file. On Windows, `python app\tools\build_data.py --skip-build` previews it without rebuilding.

| Section | Shows |
| --- | --- |
| Overview | What viewers ask about, trends and key findings |
| Categories | Each category, how subjects connect, what answers talk about |
| Questions | Every question, its opening and ▶ to play the answer |
| Insights | Answer lengths, ages, cities and words |
| Episodes | Length, pace and subjects of every episode |
| Episode explorer | The video with a live transcript, Roman Urdu or English |
| About | How to use the app and how the data was made |
| Ganji FM | A radio in the sidebar: whole episodes, or one subject's answers back to back, while you browse |

Run `bash app/run.sh` again after changing the subtitles, the labels (`app/tools/question_labels.json`), the categories (`app/tools/config.json`) or the colours (`app/skins/`).

## Sources

- [Ask Ganji Swag playlist](https://www.youtube.com/playlist?list=PLinUrn8TVRE-hm3-CsyoQaySKYbxLtG6B)
- [CrisperWhisper](https://github.com/nyrahealth/CrisperWhisper/blob/main/DOCS.md) and its [2.0 Large model](https://huggingface.co/nyralabs/CrisperWhisper2.0_large)
- [Urdu-to-Roman model](https://huggingface.co/Mavkif/m2m100_rup_ur_to_rur)

## Disclaimer and legal notice

Ask Ganji Swag Analytics is an unofficial, non-commercial fan project. It is not made, endorsed or sponsored by Ask Ganji Swag or anyone involved in the show. The show's name, logo, episodes and words belong to their creators, and the models listed above belong to their owners, each under its own licence.

**What it shares, and what it doesn't**

- **No video or audio.** An episode's audio is downloaded only to be transcribed on the maintainer's computer, and is deleted once its subtitles are made. No audio or video is kept in this repository or served by the site.
- **Playback stays on YouTube.** Episodes play only in YouTube's own embedded player, in privacy-enhanced mode and within YouTube's embed rules: the player is shown on the page at 200 × 200 pixels or more whenever it plays, and the site offers no hidden, audio-only or background playback. If a video is removed, made private or closed to embedding, it stops playing here too.
- **Subtitles.** The transcripts and translations are machine-made from each episode, in full, so their words belong to the show. They are shared to make the episodes searchable and accessible, and in the app every line links back to its moment in the original video.
- **Questions.** The titles come from the videos' own chapters and descriptions.
- **Analysis.** The categories, counts, charts, word statistics and the Ganji model are this project's own work.
- **No money.** The site itself shows no ads, has no sign-ups and asks for no payment.

**The basis it relies on.** The project uses the show for research, commentary and accessibility. It studies what viewers ask, points people to the original videos rather than replacing them, credits the creators throughout, and earns nothing. These are the purposes that copyright exceptions such as fair use (United States) and fair dealing (Pakistan, India, the United Kingdom) exist for. Whether a particular use qualifies is decided case by case, though, so this is the project's good-faith reading, not a guarantee and not legal advice.

**Rights holders.** If you own the rights to anything here and want it changed or removed, [open an issue](https://github.com/reeyan-afzal-khan/ASK-GANJI-SWAG-ANALYSIS/issues) and I will comply.
