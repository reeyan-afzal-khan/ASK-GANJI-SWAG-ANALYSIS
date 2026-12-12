"""A live progress line for the long GPU passes, so a quiet terminal never looks stuck.

Each pass says how far through its audio it is. The line shows the share done, the time left at the
speed so far, the time since the pass began and, where there is some, the latest text it worked on:

    episode_246: word timing  44% ████████░░░░░░░░░░ 1:31:34 of 3:28:08, about 40 min left (32:54 so far) │ tu ne bas ussi ko apna sab

On a terminal the line is redrawn in place every second, so its clock keeps moving while the GPU works
on one long piece, and whatever else is printed meanwhile goes above it. In a pipe or a log file the
same line, without the bar, is printed in full every five minutes instead. One line at a time:

    with Progress('episode_246: word timing', total=duration) as progress:
        for window in windows:
            ...
            progress.update(window_end, preview=roman_text)
"""
import contextlib
import logging
import os
import shutil
import sys
import threading
import time

ERASE = '\r\x1b[K'  # back to the start of the line, and clear it
BAR = 18            # cells in the bar
EVERY = 300.0       # seconds between full lines when the output is not a terminal
TICK = 1.0          # seconds between redraws on a terminal


def clock(seconds):
    """4:05 below an hour, 1:31:35 from an hour on."""
    minutes, seconds = divmod(max(0, int(seconds)), 60)
    hours, minutes = divmod(minutes, 60)
    return f'{hours}:{minutes:02}:{seconds:02}' if hours else f'{minutes}:{seconds:02}'


def time_left(seconds):
    minutes = round(seconds / 60)
    if minutes < 1:
        return 'under a minute left'
    if minutes < 60:
        return f'about {minutes} min left'
    return f'about {minutes // 60} h {minutes % 60:02} min left'


def readable(text):
    """The text as one terminal line can show it: spaces collapsed, and only Latin letters, digits and
    punctuation, since Urdu or Hindi letters run right to left and upset the line's width."""
    kept = ''.join(c for c in text if c.isspace() or (c.isprintable() and (ord(c) < 0x250 or 0x2000 <= ord(c) < 0x2070)))
    return ' '.join(kept.split())


def line(label, done, total, elapsed, left=None, preview='', width=None, fancy=True):
    """The progress line: `done` of `total` seconds of audio, `elapsed` seconds so far and about `left`
    seconds to go (None while that is not known yet). With a width (a terminal) it has a bar and is cut
    to fit, the preview giving way first and then the bar; without one (a log) it has no bar and at
    most the preview's last 80 characters."""
    so_far = f'({clock(elapsed)} so far)'
    if total:
        share = min(1.0, max(0.0, done / total))
        where = f'{clock(min(done, total))} of {clock(total)}, {"working out the time left" if left is None else time_left(left)} {so_far}'
    else:
        share, where = None, so_far
    sep, more = (' │ ', '…') if fancy else (' | ', '...')
    preview = readable(preview or '')
    if width is None:
        text = ' '.join(part for part in (label, None if share is None else f'{share:.0%}', where) if part)
        return text + (sep + newest(preview, 80, more) if preview else '')
    if share is None:
        shapes = [f'{label} {where}']
    else:
        filled = round(share * BAR)
        bar = ('█' if fancy else '#') * filled + ('░' if fancy else '-') * (BAR - filled)
        shapes = [f'{label} {share:4.0%} {bar} {where}', f'{label} {share:4.0%} {where}']
    for text in shapes:
        if len(text) <= width:
            room = width - len(text) - len(sep)
            if preview and room >= 12:
                text += sep + newest(preview, room, more)
            return text
    return shapes[-1][:width]


def newest(text, room, more):
    """The end of text in `room` characters, from the start of a word where it can."""
    if len(text) <= room:
        return text
    kept = text[len(text) - room + len(more):]
    if ' ' in kept and not text[len(text) - len(kept) - 1].isspace():
        kept = kept[kept.index(' ') + 1:]
    return more + kept


def terminal(stream):
    """Whether stream is a terminal that can redraw a line in place."""
    try:
        return bool(stream.isatty()) and os.environ.get('TERM') != 'dumb'
    except (AttributeError, ValueError, OSError):
        return False


class Progress:
    """How far a long pass is, as a with statement around it. `total` is in seconds of audio; None
    shows only the time so far, for a wait of unknown length, and 0 shows nothing (no work to do)."""

    def __init__(self, label, total=None, *, stream=None, every=EVERY, tick=TICK, timer=time.monotonic):
        self.label, self.total, self.done, self.preview = label, total, 0.0, ''
        self.stream = sys.stdout if stream is None else stream
        self.every, self.tick, self.timer = every, tick, timer
        self.started = self.base = self.printed = self.drawn = timer()
        self.quiet = total == 0
        self.live = not self.quiet and terminal(self.stream)
        self.fancy = 'utf' in str(getattr(self.stream, 'encoding', None) or '').lower()
        self.lock = threading.RLock()
        self.shown = self.partial = False
        self.stopping = threading.Event()
        self.thread, self.undo = None, []

    def __enter__(self):
        if self.live:
            with self.lock:
                self._redirect()
                self._draw()
            if self.tick:
                self.thread = threading.Thread(target=self._ticker, name='progress-line', daemon=True)
                self.thread.start()
        return self

    def __exit__(self, *exc):
        self.close()

    def update(self, done, preview=None):
        """Now `done` seconds of the audio are through; `preview` is the latest text, if any."""
        with self.lock:
            self.done = done
            if preview:
                self.preview = preview
            now = self.timer()
            if self.live:
                if not self.partial and now - self.drawn >= 0.1:
                    self._draw()
            elif not self.quiet and now - self.printed >= self.every:
                self.printed = now
                self.stream.write(self.text() + '\n')
                self.stream.flush()

    def advance(self, seconds, preview=None):
        """Another `seconds` of the audio are through."""
        self.update(self.done + seconds, preview)

    def restart(self, total=None):
        """Count from nothing again, as when a pass starts its audio over; the time so far keeps running.
        A total, if given, replaces the old one."""
        with self.lock:
            if total is not None:
                self.total = total
            self.done, self.base = 0.0, self.timer()

    def text(self, width=None):
        now = self.timer()
        working = now - self.base
        left = working * (self.total - self.done) / self.done if self.total and self.done > 0 and working >= 3 else None
        return line(self.label, self.done, self.total, now - self.started, left, self.preview, width, self.fancy)

    def close(self):
        try:
            if self.thread is not None:
                self.stopping.set()
                self.thread.join()
                self.thread = None
        finally:  # even when Ctrl+C lands here, the line comes down and print goes back to normal
            with self.lock:
                self.live = False
                self._erase()
                while self.undo:
                    self.undo.pop()()

    def _ticker(self):
        while not self.stopping.wait(self.tick):
            with self.lock:
                if self.live and not self.partial:
                    self._draw()

    def _draw(self):
        try:
            width = shutil.get_terminal_size((100, 24)).columns - 1
            self.stream.write(ERASE + self.text(width))
            self.stream.flush()
        except (OSError, ValueError):
            return
        self.shown, self.drawn = True, self.timer()

    def _erase(self):
        if self.shown:
            self.shown = False
            try:
                self.stream.write(ERASE)
                self.stream.flush()
            except (OSError, ValueError):
                pass

    def _redirect(self):
        """Send what else is printed to this terminal, by print or by logging, through _Above."""
        if self.stream is not sys.stdout and self.stream is not sys.stderr:
            return
        above = {}
        for name in ('stdout', 'stderr'):
            stream = getattr(sys, name)
            if terminal(stream) and not isinstance(stream, _Above):
                above[id(stream)] = proxy = _Above(stream, self)
                setattr(sys, name, proxy)
                self.undo.append(lambda name=name, stream=stream: setattr(sys, name, stream))
        loggers = [logging.getLogger()] + [x for x in list(logging.Logger.manager.loggerDict.values()) if isinstance(x, logging.Logger)]
        for logger in loggers:
            for handler in list(logger.handlers):
                proxy = above.get(id(getattr(handler, 'stream', None)))
                if proxy is not None and isinstance(handler, logging.StreamHandler):
                    old = handler.setStream(proxy)
                    self.undo.append(lambda handler=handler, old=old: handler.setStream(old))


class _Above:
    """Stands in for sys.stdout or sys.stderr while a progress line is shown: the line comes down
    before anything else is written, and goes back up below it once that ends a line."""

    def __init__(self, stream, progress):
        self._stream, self._progress = stream, progress

    def write(self, text):
        progress = self._progress
        with progress.lock:
            progress._erase()
            written = self._stream.write(text)
            self._stream.flush()
            if text:
                progress.partial = not text.endswith('\n')
            if progress.live and not progress.partial:
                progress._draw()
        return written

    def flush(self):
        self._stream.flush()

    def __getattr__(self, name):
        return getattr(self._stream, name)


def waiting(future, label):
    """future.result(), with a line that keeps time until it is ready."""
    if future.done():
        return future.result()
    with Progress(label):
        return future.result()


class ChunkLines(logging.Filter):
    """Moves a progress line along with the lines a library logs as it goes, for a pass whose loop runs
    inside the library: CrisperWhisper's continuation transcription logs 'Continuation longform…:
    12488.2s -> 450 chunk(s)' as it starts on the audio, then 'Chunk 12/450: …' for each chunk.
    Add it to the logging handlers that print those lines, and transcribe inside following()."""

    def __init__(self):
        super().__init__()
        self.progress = None

    @contextlib.contextmanager
    def following(self, label, **options):
        with Progress(label, **options) as progress:
            self.progress = progress
            try:
                yield progress
            finally:
                self.progress = None

    def filter(self, record):
        progress, message, args = self.progress, record.msg, record.args
        try:
            if progress is not None and isinstance(message, str) and isinstance(args, tuple) and len(args) >= 2:
                if message.startswith('Continuation longform') and isinstance(args[0], (int, float)):
                    progress.restart(total=float(args[0]))  # each try starts again from the first chunk
                elif message.startswith('Chunk %d/%d') and progress.total and args[1]:
                    progress.update(progress.total * args[0] / args[1])
        except Exception:  # a progress line is never a reason to lose a log line
            pass
        return True
