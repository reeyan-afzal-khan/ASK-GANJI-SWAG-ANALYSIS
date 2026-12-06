"""Download one YouTube episode and add its questions to docs/episode-index.md.

Give its episode number and direct video URL. Its audio goes to the root folder as episode_NNN.mp3,
where it waits until the episode has its subtitles. Audio already there is used as it is, and an
episode that already has both subtitles is not downloaded again. The video's chapters become the
episode's questions in the index. If chapters are missing, retry with the same number and URL later.
"""
import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / '.shared'))
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'app' / 'tools'))
from paths import AUDIO, DOWNLOADS, ENGLISH, INDEX, ROMAN
from subtitles import atomic_write
from build_data import read_index

# Chapters that are not questions, and the name the index gives the comments segment.
NOT_A_QUESTION = re.compile(r'(?:intro(?:duction)?|outro|ending|end screen)', re.I)
COMMENTS = re.compile(r'(?:youtube )?comments?', re.I)
TIMESTAMP = re.compile(r'^\s*(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\s*[-–—:]?\s*(.+?)\s*$')


def video_of(url):
    """The YouTube video ID in a URL, if it has one."""
    try:
        link = urlparse(url or '')
        host = link.hostname or ''
    except ValueError:
        return None
    if link.scheme not in ('https', 'http'):
        return None
    if host in ('youtu.be', 'www.youtu.be'):
        video = link.path.strip('/')
    elif host == 'youtube.com' or host.endswith('.youtube.com'):
        if link.path.rstrip('/') == '/watch':
            video = parse_qs(link.query).get('v', [''])[0]
        else:
            path = re.fullmatch(r'/(?:live|shorts|embed)/([^/]+)/?', link.path)
            video = path[1] if path else ''
    else:
        return None
    return video if re.fullmatch(r'[A-Za-z0-9_-]+', video) else None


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
    items = [f'{order}. [{title}](https://www.youtube.com/watch?v={video}&t={start}s)'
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
    video = video_of(url)
    cached = downloaded_videos(DOWNLOADS)
    before = next((vid for vid, n in cached.items() if n == number), None)
    if before and video and before != video:
        raise ValueError(f'episode {number} was downloaded from video {before}, not {video}. Choose another '
                         f'number, or if that download was the mistake, delete .cache/downloads/{name}.info.json '
                         f'and {name}.mp3 (and its subtitles, if any were made) first.')
    if video in cached and cached[video] != number:
        raise ValueError(f'video {video} was already downloaded as episode {cached[video]}')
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
    parser.add_argument('number', type=int, help='Episode number')
    parser.add_argument('url', help='Direct YouTube video URL')
    args = parser.parse_args()
    video = video_of(args.url)
    if args.number < 1 or not video:
        parser.error('give a positive NUMBER and a direct YouTube video URL')
    try:
        index = read_index(INDEX)
        indexed = {vid for _, vid, _ in index.get(args.number, []) if vid}
        if indexed and video not in indexed:
            raise ValueError(f'episode {args.number} is already indexed for video {", ".join(sorted(indexed))}')
        for number, items in index.items():
            if number != args.number and any(vid == video for _, vid, _ in items):
                raise ValueError(f'video {video} is already indexed as episode {number}')
        print(index_episode(args.number, download(args.number, args.url)))
    except subprocess.CalledProcessError as exc:
        setup = os.environ.get('SETUP_COMMAND', 'bash scripts/01-setup/run.sh')
        parser.exit(1, f'Error: yt-dlp failed ({exc.returncode}). If YouTube changed something, update it: {setup} download\n')
    except (ValueError, OSError, KeyError) as exc:
        parser.exit(1, f'Error: {exc}\n')


if __name__ == '__main__':
    main()
