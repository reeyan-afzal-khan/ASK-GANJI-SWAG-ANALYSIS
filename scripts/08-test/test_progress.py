import io
import logging
import os
import sys
import threading
import time
import unittest
from concurrent.futures import Future
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'.shared'))
from progress import ERASE, ChunkLines, Progress, clock, line, newest, readable, time_left, waiting


class Terminal(io.StringIO):
    """Everything a terminal was sent, as text."""
    encoding='utf-8'
    def isatty(self):return True


class Clock:
    def __init__(self):self.now=100.0
    def __call__(self):return self.now


def screen(sent):
    """The lines a terminal shows after it was sent `sent`: \\r goes back to the start of the line and ESC[K clears the rest of it."""
    lines,column,i=[''],0,0
    while i<len(sent):
        if sent.startswith('\x1b[K',i):
            lines[-1]=lines[-1][:column];i+=3;continue
        c=sent[i];i+=1
        if c=='\r':column=0
        elif c=='\n':lines.append('');column=0
        else:lines[-1]=lines[-1][:column]+c+lines[-1][column+1:];column+=1
    return lines


class ProgressLineTests(unittest.TestCase):
    def test_times_read_as_a_clock_and_in_minutes_left(self):
        self.assertEqual([clock(s) for s in (0,65,3599,3600,12488.2)],['0:00','1:05','59:59','1:00:00','3:28:08'])
        self.assertEqual([time_left(s) for s in (20,90,2430,3600,7290)],
                         ['under a minute left','about 2 min left','about 40 min left','about 1 h 00 min left','about 2 h 02 min left'])

    def test_the_line_shows_the_share_position_time_left_and_latest_words(self):
        words='tu ne bas ussi ko apna sab'
        full=line('episode_246: word timing',5494.5,12488.2,1974,2428,words,width=200)
        self.assertEqual(full,'episode_246: word timing  44% '+'█'*8+'░'*10+' 1:31:34 of 3:28:08, about 40 min left (32:54 so far) │ '+words)
        # A narrower terminal keeps the newest words, then drops them, then the bar.
        main=full.split(' │ ')[0]
        self.assertEqual(line('episode_246: word timing',5494.5,12488.2,1974,2428,words,width=len(main)+15),main+' │ …ko apna sab')
        self.assertEqual(line('episode_246: word timing',5494.5,12488.2,1974,2428,words,width=len(main)+14),main)
        narrow=line('episode_246: word timing',5494.5,12488.2,1974,2428,words,width=len(main)-1)
        self.assertNotIn('█',narrow);self.assertIn('44% 1:31:34 of 3:28:08',narrow);self.assertLessEqual(len(narrow),len(main)-1)
        self.assertEqual(len(line('episode_246: word timing',5494.5,12488.2,1974,2428,words,width=30)),30)
        # The newest words start at a word where they can.
        self.assertEqual((newest(words,15,'…'),newest(words,26,'…'),newest('abcdefghijklmnop',10,'…')),('…ko apna sab',words,'…hijklmnop'))
        # A log line has no bar; the time left is worked out once a few seconds have passed.
        self.assertEqual(line('episode_246: English',600,12000,700,13300,'And then he said that.',fancy=False),
                         'episode_246: English 5% 10:00 of 3:20:00, about 3 h 42 min left (11:40 so far) | And then he said that.')
        self.assertIn('working out the time left',line('episode_246: English',10,12000,2,None,width=200))
        self.assertEqual(line('Reading the audio of episode_246',0,None,42,width=100),'Reading the audio of episode_246 (0:42 so far)')
        # Urdu letters would be drawn right to left, so only Latin text is shown.
        self.assertEqual(readable('Canada visa اور masters\nka  sawal'),'Canada visa masters ka sawal')


class ProgressTests(unittest.TestCase):
    def test_a_log_gets_the_full_line_every_five_minutes(self):
        out,timer=io.StringIO(),Clock()
        with Progress('episode_001: English',total=1000,stream=out,timer=timer) as progress:
            progress.update(100,'Hello there.')
            timer.now+=299;progress.update(200)
            self.assertEqual(out.getvalue(),'')
            timer.now+=2;progress.update(300)
        self.assertEqual(out.getvalue(),'episode_001: English 30% 5:00 of 16:40, about 12 min left (5:01 so far) | Hello there.\n')

    def test_a_terminal_line_is_redrawn_in_place_with_other_output_above_it(self):
        term,timer=Terminal(),Clock()
        log=logging.getLogger('test-progress');handler=logging.StreamHandler(term)
        log.addHandler(handler);log.propagate=False
        try:
            with patch('sys.stdout',term),patch.dict(os.environ,{'COLUMNS':'200'}):
                with Progress('episode_001: word timing',total=100,tick=None,timer=timer) as progress:
                    self.assertIsNot(sys.stdout,term)
                    progress.update(10)
                    timer.now+=5;progress.update(20,'haan bhai')
                    print('[CONFIG] a line')
                    log.warning('careful')
                    shown=screen(term.getvalue())
                self.assertIs(sys.stdout,term)
            self.assertIs(handler.stream,term)
        finally:
            log.removeHandler(handler)
        self.assertEqual(shown[:2],['[CONFIG] a line','careful'])
        self.assertEqual(shown[2],'episode_001: word timing  20% '+'█'*4+'░'*14+' 0:20 of 1:40, under a minute left (0:05 so far) │ haan bhai')
        self.assertEqual(screen(term.getvalue()),['[CONFIG] a line','careful',''])
        self.assertTrue(term.getvalue().endswith(ERASE))

    def test_the_clock_keeps_moving_while_nothing_reports(self):
        term=Terminal()
        with Progress('Reading the audio of episode_001',stream=term,tick=0.01):
            time.sleep(0.2)
        self.assertGreater(term.getvalue().count(ERASE+'Reading the audio of episode_001'),3)
        self.assertEqual(screen(term.getvalue()),[''])

    def test_no_work_shows_nothing_and_starting_over_keeps_the_time_so_far(self):
        term,timer=Terminal(),Clock()
        with Progress('episode_001: decoding loops',total=0,stream=term) as progress:
            progress.advance(5)
        self.assertEqual(term.getvalue(),'')
        progress=Progress('x',stream=io.StringIO(),timer=timer)
        timer.now+=50;progress.restart(total=1000)
        timer.now+=10;progress.update(100)
        self.assertEqual(progress.text(),'x 10% 1:40 of 16:40, about 2 min left (1:00 so far)')

    def test_waiting_shows_a_line_only_until_the_result_is_ready(self):
        ready,later,term=Future(),Future(),Terminal()
        ready.set_result(5)
        with patch('sys.stdout',term):
            self.assertEqual(waiting(ready,'Reading the audio of episode_001'),5)
            self.assertEqual(term.getvalue(),'')
            threading.Timer(0.05,later.set_result,(7,)).start()
            self.assertEqual(waiting(later,'Reading the audio of episode_002'),7)
        self.assertIn('Reading the audio of episode_002 (0:00 so far)',term.getvalue())
        self.assertEqual(screen(term.getvalue()),[''])

    def test_transcription_progress_follows_the_chunk_lines(self):
        chunks,term,timer=ChunkLines(),Terminal(),Clock()
        record=lambda message,*args:logging.LogRecord('crisperwhisper.longform.continuation',logging.INFO,__file__,1,message,args,None)
        with chunks.following('episode_001: transcription',stream=term,tick=None,timer=timer) as progress:
            self.assertIs(chunks.progress,progress)
            self.assertTrue(chunks.filter(record('Continuation longform (+timestamps): %.1fs -> %d chunk(s) (stride=%.0fs, overlap=%.0fs)',1000.0,40,25.0,5.0)))
            timer.now+=100
            self.assertTrue(chunks.filter(record('Chunk %d/%d: %d words (%d confirmed, %d timed)',10,40,60,55,55)))
            self.assertEqual((progress.total,progress.done),(1000.0,250.0))
            # Other lines, even malformed ones, pass untouched and move nothing.
            self.assertTrue(chunks.filter(record('Chunk %d/%d: words','x','y')))
            self.assertTrue(chunks.filter(record('Continuation longform dual (%s): %.1fs -> %d chunk(s)','a,b',1000.0,40)))
            self.assertEqual((progress.total,progress.done),(1000.0,250.0))
        self.assertIsNone(chunks.progress)
        self.assertIn('episode_001: transcription  25%',term.getvalue())
        self.assertTrue(chunks.filter(record('Chunk %d/%d: %d words',1,2,3)))


if __name__=='__main__':
    unittest.main()
