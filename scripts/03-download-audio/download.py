"""Download new episodes of the playlist and add their questions to docs/episode-index.md.

With no arguments, every video in the playlist that the index does not list yet counts as new: normally
just the last one. A video is known by its ID, never by its title, which YouTube lets the channel change
or test in several versions at once. A new video's number comes from its title ("... | Ask Ganjiswag
#243"), or else it is the next free number, oldest video first; once downloaded, it keeps that number
whatever its title becomes. Two videos claiming one number are reported, not guessed between. Its audio
goes to the root folder as episode_NNN.mp3, where it waits until the episode has its subtitles. Audio
already there is used as it is, and an episode that already has both subtitles is not downloaded again.
The video's chapters become the episode's questions in the index; a video without chapters yet gets
them when this runs again.

NUMBER and URL download one chosen video instead.
"""
import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / '.shared'))
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'app' / 'tools'))
from paths import AUDIO, DOWNLOADS, ENGLISH, INDEX, PLAYLIST, ROMAN
from subtitles import atomic_write
from build_data import read_index

PLAYLIST_ID = PLAYLIST.split('list=')[1]
# "Ask Ganjiswag #243" or "Ask Ganjiswag Special Episode #225", but not "#1 mistake | Ask Ganjiswag".
NUMBER = re.compile(r'ganji\s*swag[^|#]*#\s*(\d+)', re.I)
# Chapters that are not questions, and the name the index gives the comments segment.
NOT_A_QUESTION = re.compile(r'(?:intro(?:duction)?|outro|ending|end screen)', re.I)
COMMENTS = re.compile(r'(?:youtube )?comments?', re.I)
TIMESTAMP = re.compile(r'^\s*(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\s*[-–—:]?\s*(.+?)\s*$')


def episode_number(title):
    """The episode number in a video's title, if it has one."""
    match = NUMBER.search(title or '')
    return int(match.group(1)) if match else None


def video_of(url):
    """The YouTube video ID in a URL, if it has one."""
    match = re.search(r'(?:[?&]v=|youtu\.be/|/shorts/|/live/)([\w-]+)', url or '')
    return match.group(1) if match else None


def downloaded_videos(folder=None):
    """{video id: episode number} of the videos downloaded before, from the metadata that stays in
    .cache/downloads/ as episode_NNN.info.json. It ties a video to its number until the index does."""
    videos = {}
    for path in sorted(Path(folder or DOWNLOADS).glob('episode_*.info.json')):
        number = path.name[len('episode_'):-len('.info.json')]
        if not number.isdigit():
            continue
        try:
            video = json.loads(path.read_text(encoding='utf-8')).get('id')
        except (OSError, ValueError):
            continue
        if video:
            videos.setdefault(video, int(number))
    return videos


def new_episodes(entries, index, downloaded=None):
    """The playlist's videos that the index does not list: [(number, video id, title)] oldest first, and
    [(video id, title, why)] for those left alone because their number is unclear.

    A video is known by its ID. One downloaded before keeps the number it was downloaded under, so a
    renamed title changes nothing. Otherwise the number comes from the title, and a title without one
    takes the next free number, oldest video first, whichever way the playlist is sorted; a place in the
    playlist is never a number, since a removed video shifts every place after it. Two new videos on one
    number, or a number the index already gives another video, are reported rather than guessed."""
    indexed = {video: number for number, items in index.items() for _, video, _ in items}
    downloaded = {video: number for video, number in (downloaded or {}).items() if video not in indexed}
    entries = [entry for entry in entries if entry.get('id')]
    # The show's playlist lists the newest video first; the numbers it already knows tell which way it runs.
    known = [indexed.get(e['id']) or downloaded.get(e['id']) or episode_number(e.get('title')) for e in entries]
    known = [number for number in known if number]
    if len(known) > 1 and known[0] > known[-1]:
        entries = entries[::-1]
    claims, untitled = {}, []
    for entry in entries:
        video, title = entry['id'], entry.get('title') or ''
        if video in indexed:
            continue
        number = downloaded.get(video) or episode_number(title)
        if number:
            claims.setdefault(number, []).append((video, title))
        else:
            untitled.append((video, title))
    found, problems = [], []
    for number, videos in sorted(claims.items()):
        others = sorted({video for _, video, _ in index.get(number, [])} - {video for video, _ in videos})
        if number in index:
            problems += [(video, title, f'it would be episode {number}, which the index already gives to video '
                          f'{", ".join(others) or "(none)"}') for video, title in videos]
        elif len(videos) > 1:
            problems += [(video, title, f'{len(videos)} new videos would be episode {number}: '
                          f'{", ".join(v for v, _ in videos)}') for video, title in videos]
        else:
            found.append((number, *videos[0]))
    last = max([*index, *claims, *downloaded.values()], default=0)
    for video, title in untitled:
        last += 1
        found.append((last, video, title))
    return sorted(found), problems


def chapters_of(info):
    """(title, start second) of a video's chapters, or else of the timestamps in its description."""
    chapters = [(chapter.get('title') or '', int(chapter['start_time'])) for chapter in info.get('chapters') or []]
    if chapters:
        return chapters
    found = []
    for line in (info.get('description') or '').splitlines():
        if match := TIMESTAMP.match(line):
            hours, minutes, seconds, title = match.groups()
            found.append((title, int(hours or 0) * 3600 + int(minutes) * 60 + int(seconds)))
    # A lone time in the description's text is not a chapter list, which starts at zero.
    return found if len(found) > 1 and found[0][1] == 0 else []


def questions_of(chapters):
    """The chapters as index entries: without the intro and outro, the comments named as elsewhere."""
    questions = []
    for title, start in chapters:
        title = title.strip()
        if COMMENTS.fullmatch(title):
            questions.append(('Youtube Comments', start))
        elif title and not NOT_A_QUESTION.fullmatch(title):
            questions.append((title, start))
    return questions


def index_block(number, video, questions):
    items = [f'{order}. [{title}](https://youtu.be/{video}?list={PLAYLIST_ID}&t={start})'
             for order, (title, start) in enumerate(questions, 1)]
    return '\n'.join(['<details open>', f'<summary><strong>Episode {number:03d}</strong></summary>', '', *items, '', '</details>'])


def add_to_index(path, number, video, questions):
    """Add the episode's block after the last one; what the index already holds is never changed."""
    text = Path(path).read_text(encoding='utf-8')
    end = text.rfind('</details>')
    block = index_block(number, video, questions)
    if end < 0:
        updated = f'{text.rstrip()}\n\n{block}\n'
    else:
        end += len('</details>')
        updated = f'{text[:end]}\n\n{block}{text[end:]}'
    atomic_write(path, updated)


def yt_dlp(*arguments):
    return subprocess.run(['yt-dlp', '--no-warnings', *arguments], check=True, stdout=subprocess.PIPE, encoding='utf-8').stdout


def has_subtitles(name):
    """Whether the episode has its Roman Urdu and English subtitles, which is all it needs its audio for."""
    return all((folder / f'{name}.srt').is_file() and (folder / f'{name}.srt').stat().st_size > 0 for folder in (ROMAN, ENGLISH))


def download(number, url):
    """The episode's audio, unless it is in the root folder already or the episode has its subtitles, and
    always its metadata, which may have changed. yt-dlp works in .cache/downloads/, so a download that stops
    leaves nothing in the root folder; only the finished audio moves there."""
    name = f'episode_{number:03d}'
    audio = AUDIO / f'{name}.mp3'
    DOWNLOADS.mkdir(parents=True, exist_ok=True)
    # Never put one video's audio or metadata under the number another video was downloaded as.
    before = {n: v for v, n in downloaded_videos(DOWNLOADS).items()}.get(number)
    if before and video_of(url) and before != video_of(url):
        raise ValueError(f'episode {number} was downloaded from video {before}, not {video_of(url)}. Choose another '
                         f'number, or if that download was the mistake, delete .cache/downloads/{name}.info.json '
                         f'and {name}.mp3 (and its subtitles, if any were made) first.')
    common = ['--no-playlist', '--write-info-json', '-P', str(DOWNLOADS), '-o', f'{name}.%(ext)s', '--', url]
    if audio.is_file() or has_subtitles(name):
        why = f'{audio.name} is in the root folder' if audio.is_file() else 'it already has both subtitles'
        print(f'[SKIP] {name}: {why}; reading its chapters', flush=True)
        subprocess.run(['yt-dlp', '--no-warnings', '--skip-download', *common], check=True)
    else:
        print(f'[START] {name}: {url}', flush=True)
        subprocess.run(['yt-dlp', '--extract-audio', '--audio-format', 'mp3', '--audio-quality', '0',
                        '--sleep-interval', '5', '--max-sleep-interval', '15', *common], check=True)
        (DOWNLOADS / audio.name).replace(audio)
    return json.loads((DOWNLOADS / f'{name}.info.json').read_text(encoding='utf-8'))


def index_episode(number, info, index_path=INDEX):
    """Add the episode to the index, once. Returns how it went, in words."""
    name = f'Episode {number:03d}'
    if number in read_index(index_path):
        return f'{name} is already in the index.'
    questions = questions_of(chapters_of(info))
    if not questions:
        return f'{name} has no chapters on YouTube yet, so no questions were added. Run this again once it has.'
    add_to_index(index_path, number, info['id'], questions)
    return f'{name}: added {len(questions)} questions to {Path(index_path).name}.'


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('number', nargs='?', type=int, help='Episode number of a chosen video')
    parser.add_argument('url', nargs='?', help='Its URL')
    args = parser.parse_args()
    if (args.number is None) != (args.url is None) or (args.number is not None and args.number < 1):
        parser.error('give both a positive NUMBER and a URL, or neither for the newest episode')
    try:
        if args.number:
            print(index_episode(args.number, download(args.number, args.url)))
            return
        print('Reading the playlist', flush=True)
        playlist = json.loads(yt_dlp('--flat-playlist', '--dump-single-json', PLAYLIST))
        found, problems = new_episodes(playlist['entries'], read_index(INDEX), downloaded_videos())
        for video, title, why in problems:
            print(f'[CHECK] Left alone: video {video} "{title}": {why}.\n'
                  f'        Once you know its number, add it with: '
                  f'bash scripts/03-download-audio/run.sh NUMBER https://youtu.be/{video}', flush=True)
        if not found and not problems:
            print(f'Nothing new: all {len(playlist["entries"])} videos of the playlist are in the index.')
        for number, video, title in found:
            # The title is only for reading: YouTube may show another version of it elsewhere.
            print(f'New: episode {number}, video {video}, "{title}"', flush=True)
            print(index_episode(number, download(number, f'https://www.youtube.com/watch?v={video}')))
    except subprocess.CalledProcessError as exc:
        setup = os.environ.get('SETUP_COMMAND', 'bash scripts/01-setup/run.sh')
        parser.exit(1, f'Error: yt-dlp failed ({exc.returncode}). If YouTube changed something, update it: {setup} download\n')
    except (ValueError, OSError, KeyError) as exc:
        parser.exit(1, f'Error: {exc}\n')


if __name__ == '__main__':
    main()
