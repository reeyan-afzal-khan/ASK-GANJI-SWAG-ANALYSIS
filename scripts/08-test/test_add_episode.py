import importlib.util
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

HERE=Path(__file__).resolve()
sys.path.insert(0,str(HERE.parents[1]/'.shared'))
import manage_subtitles as manage

TEST_TEMP=HERE.parents[2]/'.cache/test-tmp'
TEST_TEMP.mkdir(parents=True,exist_ok=True)

def load(folder,name):
    """A numbered step's Python file, which a plain import cannot reach."""
    spec=importlib.util.spec_from_file_location(name,HERE.parents[1]/folder/f'{name}.py')
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

download=load('03-download-audio','download')
romanize=load('05-romanize','romanize')

CHAPTERS=[{'title':'Intro','start_time':0,'end_time':190},{'title':'Comments','start_time':190,'end_time':1145},
          {'title':'Pyaar ya Pressure','start_time':1145,'end_time':2233},{'title':'Outro','start_time':2233,'end_time':2300}]
INDEX='''# Index

<details open>
<summary><strong>Episode 001</strong></summary>

1. [Should I move?](https://youtu.be/old?list=PL&t=10)

</details>



'''

class NewEpisodeTests(unittest.TestCase):
    def test_download_requires_a_number_and_direct_video_url(self):
        for args in ([], ['2'], ['2', 'https://www.youtube.com/playlist?list=PL'],
                     ['2', 'https://example.com/watch?v=video']):
            with self.subTest(args=args), patch.object(sys, 'argv', ['download.py', *args]), \
                    patch.object(sys, 'stderr', io.StringIO()), patch.object(download, 'download') as fetch:
                with self.assertRaises(SystemExit) as stopped:
                    download.main()
                self.assertEqual(stopped.exception.code, 2)
                fetch.assert_not_called()

    def test_download_keeps_existing_index_assignments(self):
        index = {1: [('Should I move?', 'old', 10)]}
        cases = [('1', 'new', 'episode 1 is already indexed for video old'),
                 ('2', 'old', 'video old is already indexed as episode 1')]
        for number, video, message in cases:
            args = ['download.py', number, f'https://youtu.be/{video}']
            with self.subTest(args=args), patch.object(sys, 'argv', args), \
                    patch.object(sys, 'stderr', io.StringIO()) as error, \
                    patch.object(download, 'read_index', return_value=index), patch.object(download, 'download') as fetch:
                with self.assertRaises(SystemExit) as stopped:
                    download.main()
                self.assertEqual(stopped.exception.code, 1)
                self.assertIn(message, error.getvalue())
                fetch.assert_not_called()

    def test_downloaded_videos_come_from_the_kept_metadata(self):
        with tempfile.TemporaryDirectory(dir=TEST_TEMP) as d:
            for name,content in (('episode_245.info.json',{'id':'x'}),('episode_246.info.json',{}),('episode_abc.info.json',{'id':'y'})):
                (Path(d)/name).write_text(json.dumps(content),encoding='utf-8')
            (Path(d)/'episode_247.info.json').write_text('{broken',encoding='utf-8')
            self.assertEqual(download.downloaded_videos(d),{'x':245})

    def test_video_ids_come_from_any_youtube_url(self):
        for url in ('https://www.youtube.com/watch?v=-szQG__j0v0','https://youtu.be/-szQG__j0v0?list=PL&t=10',
                    'https://www.youtube.com/watch?list=PL&v=-szQG__j0v0','https://youtube.com/live/-szQG__j0v0',
                    'https://m.youtube.com/shorts/-szQG__j0v0'):
            self.assertEqual(download.video_of(url),'-szQG__j0v0')
        self.assertIsNone(download.video_of('https://example.com/a.mp3'))

    def test_chapters_become_questions(self):
        questions=download.questions_of(download.chapters_of({'chapters':CHAPTERS}))
        self.assertEqual(questions,[('Youtube Comments',190),('Pyaar ya Pressure',1145)])

    def test_a_chapter_that_only_starts_like_intro_stays(self):
        self.assertEqual(download.questions_of([('Introvert and alone',5),('End of my marriage',9)]),[('Introvert and alone',5),('End of my marriage',9)])

    def test_description_times_stand_in_for_chapters(self):
        description='Links below\n0:00 - Intro\n3:10 - Comments\n1:03:52 - Sapney Vs Indian Father \n4:44:21 - Outro\nThanks'
        self.assertEqual(download.questions_of(download.chapters_of({'chapters':None,'description':description})),
                         [('Youtube Comments',190),('Sapney Vs Indian Father',3832)])

    def test_a_lone_time_in_the_description_is_not_a_chapter_list(self):
        self.assertEqual(download.chapters_of({'description':'Live at 7:30 in Lahore\nTickets soon'}),[])
        self.assertEqual(download.chapters_of({}),[])

    def test_index_gains_one_block_and_reads_back(self):
        with tempfile.TemporaryDirectory(dir=TEST_TEMP) as d:
            path=Path(d)/'index.md';path.write_text(INDEX,encoding='utf-8')
            info={'id':'new-video','chapters':CHAPTERS}
            self.assertIn('added 2 questions',download.index_episode(2,info,path))
            text=path.read_text(encoding='utf-8')
            self.assertTrue(text.startswith(INDEX.rstrip('\n')))
            self.assertTrue(text.endswith('</details>\n\n\n\n'))
            read=download.read_index(path)
            self.assertEqual(read[1],[('Should I move?','old',10)])
            self.assertEqual(read[2],[('Youtube Comments','new-video',190),('Pyaar ya Pressure','new-video',1145)])
            self.assertIn('<summary><strong>Episode 002</strong></summary>',text)
            self.assertIn('[Youtube Comments](https://www.youtube.com/watch?v=new-video&t=190s)',text)
            self.assertIn('already in the index',download.index_episode(2,info,path))
            self.assertEqual(path.read_text(encoding='utf-8'),text)

    def test_video_without_chapters_adds_nothing_yet(self):
        with tempfile.TemporaryDirectory(dir=TEST_TEMP) as d:
            path=Path(d)/'index.md';path.write_text(INDEX,encoding='utf-8')
            self.assertIn('no chapters',download.index_episode(2,{'id':'new-video'},path))
            self.assertEqual(path.read_text(encoding='utf-8'),INDEX)

class DownloadTests(unittest.TestCase):
    """A new episode's audio waits in the root folder only until the episode has both subtitles."""
    def fetch(self,root,audio=False,roman=False,english=False):
        """download() of episode 244 into a made-up root folder, with yt-dlp stood in for; returns its calls."""
        folders={'AUDIO':root,'DOWNLOADS':root/'.cache'/'downloads','ROMAN':root/'roman','ENGLISH':root/'english'}
        for key,wanted in (('ROMAN',roman),('ENGLISH',english)):
            folders[key].mkdir()
            if wanted:(folders[key]/'episode_244.srt').write_text(ROMAN,encoding='utf-8')
        if audio:(root/'episode_244.mp3').write_bytes(b'put here by hand')
        calls=[]
        def yt_dlp(arguments,check):
            calls.append(arguments)
            work=Path(arguments[arguments.index('-P')+1])
            (work/'episode_244.info.json').write_text(json.dumps({'id':'v244','chapters':CHAPTERS}),encoding='utf-8')
            if '--skip-download' not in arguments:(work/'episode_244.mp3').write_bytes(b'downloaded')
        with patch.multiple(download,**folders),patch.object(download.subprocess,'run',yt_dlp):
            self.assertEqual(download.download(244,'https://youtu.be/v244')['id'],'v244')
        return calls

    def test_new_audio_alone_reaches_the_root_folder(self):
        with tempfile.TemporaryDirectory(dir=TEST_TEMP) as d:
            root=Path(d)
            self.assertNotIn('--skip-download',self.fetch(root)[0])
            self.assertEqual([p.name for p in root.iterdir() if p.is_file()],['episode_244.mp3'])
            self.assertEqual((root/'episode_244.mp3').read_bytes(),b'downloaded')
            self.assertEqual([p.name for p in (root/'.cache'/'downloads').iterdir()],['episode_244.info.json'])

    def test_audio_put_in_the_root_folder_is_used(self):
        with tempfile.TemporaryDirectory(dir=TEST_TEMP) as d:
            root=Path(d)
            self.assertIn('--skip-download',self.fetch(root,audio=True)[0])
            self.assertEqual((root/'episode_244.mp3').read_bytes(),b'put here by hand')

    def test_an_episode_with_both_subtitles_is_not_downloaded_again(self):
        with tempfile.TemporaryDirectory(dir=TEST_TEMP) as d:
            root=Path(d)
            self.assertIn('--skip-download',self.fetch(root,roman=True,english=True)[0])
            self.assertFalse((root/'episode_244.mp3').exists())

    def test_roman_urdu_alone_still_needs_the_audio(self):
        with tempfile.TemporaryDirectory(dir=TEST_TEMP) as d:
            self.assertNotIn('--skip-download',self.fetch(Path(d),roman=True)[0])

    def test_a_number_downloaded_from_another_video_is_refused(self):
        with tempfile.TemporaryDirectory(dir=TEST_TEMP) as d:
            root=Path(d);work=root/'.cache'/'downloads';work.mkdir(parents=True)
            (work/'episode_244.info.json').write_text(json.dumps({'id':'other'}),encoding='utf-8')
            (root/'episode_244.mp3').write_bytes(b'the other video')
            with patch.multiple(download,AUDIO=root,DOWNLOADS=work),patch.object(download.subprocess,'run') as run:
                with self.assertRaisesRegex(ValueError,'downloaded from video other, not v244'):
                    download.download(244,'https://youtu.be/v244')
            run.assert_not_called()
            self.assertEqual((root/'episode_244.mp3').read_bytes(),b'the other video')

    def test_a_downloaded_video_keeps_its_number_before_it_has_chapters(self):
        with tempfile.TemporaryDirectory(dir=TEST_TEMP) as d:
            root = Path(d)
            work = root / '.cache' / 'downloads'
            work.mkdir(parents=True)
            (work / 'episode_244.info.json').write_text(json.dumps({'id': 'v244'}), encoding='utf-8')
            with patch.multiple(download, AUDIO=root, DOWNLOADS=work), patch.object(download.subprocess, 'run') as run:
                with self.assertRaisesRegex(ValueError, 'video v244 was already downloaded as episode 244'):
                    download.download(245, 'https://youtu.be/v244')
            run.assert_not_called()

    def test_the_same_video_again_reads_its_metadata_afresh(self):
        with tempfile.TemporaryDirectory(dir=TEST_TEMP) as d:
            root=Path(d);work=root/'.cache'/'downloads';work.mkdir(parents=True)
            (work/'episode_244.info.json').write_text(json.dumps({'id':'v244','title':'Old title'}),encoding='utf-8')
            self.assertIn('--skip-download',self.fetch(root,audio=True)[0])
            self.assertNotIn('Old title',(work/'episode_244.info.json').read_text(encoding='utf-8'))


ROMAN='1\n00:00:00,000 --> 00:00:02,000\nCanada visa aur masters\n\n'
SOURCE=ROMAN.replace('aur','اور')

class WithoutTheOriginalSrtTests(unittest.TestCase):
    """Most episodes' original SRTs are gone; their words live on in the alignment cache."""
    def folders(self,root):
        source,roman,cache=root/'source',root/'roman',root/'alignment'
        for folder in (source,roman,cache):folder.mkdir()
        (roman/'episode_001.srt').write_text(ROMAN,encoding='utf-8')
        (cache/'episode_001.json').write_text(json.dumps({'version':1,'source_sha256':'made from a file now gone','duration':3.0,'gaps':[],
            'cues':[[0.0,2.0,SOURCE.split('\n')[2],'Canada visa aur masters',[[0.0,0.4,-.1],[0.5,0.9,-.1],[1.0,1.4,-.1],[1.5,1.9,-.1]]]]}),encoding='utf-8')
        return source,roman,cache

    def test_cache_is_the_record_once_the_srt_is_gone(self):
        with tempfile.TemporaryDirectory(dir=TEST_TEMP) as d:
            source,roman,cache=self.folders(Path(d))
            with patch.object(manage,'ALIGNMENT',cache),patch.object(manage,'REPORTS',Path(d)/'reports'),patch.object(manage,'ROOT',Path(d)):
                self.assertIsNotNone(manage.alignment_for(roman/'episode_001.srt',source))
                self.assertFalse(manage.pace(roman,source))

    def test_an_srt_that_differs_from_the_cache_still_wins(self):
        with tempfile.TemporaryDirectory(dir=TEST_TEMP) as d:
            source,roman,cache=self.folders(Path(d))
            (source/'episode_001.srt').write_text(SOURCE,encoding='utf-8')
            with patch.object(manage,'ALIGNMENT',cache):
                self.assertIsNone(manage.alignment_for(roman/'episode_001.srt',source))

    def test_validation_counts_both_kinds_of_episode(self):
        # Episode 1 has only its cache and episode 2 only its SRT; neither may lack a Roman file.
        with tempfile.TemporaryDirectory(dir=TEST_TEMP) as d:
            source,roman,cache=self.folders(Path(d))
            (source/'episode_002.srt').write_text(ROMAN,encoding='utf-8')
            with patch.object(manage,'ALIGNMENT',cache),patch.object(manage,'REPORTS',Path(d)/'reports'),patch.object(manage,'ENGLISH',Path(d)/'none'):
                self.assertTrue(manage.validate(roman,source))
                (roman/'episode_002.srt').write_text(ROMAN,encoding='utf-8')
                self.assertFalse(manage.validate(roman,source))
                (roman/'episode_001.srt').unlink()
                self.assertTrue(manage.validate(roman,source))

    def test_a_finished_episode_without_its_original_is_still_checked(self):
        # Episode 3's original SRT and cache were deleted once its subtitles were final.
        with tempfile.TemporaryDirectory(dir=TEST_TEMP) as d:
            source,roman,cache=self.folders(Path(d))
            reports=Path(d)/'reports'
            with patch.object(manage,'ALIGNMENT',cache),patch.object(manage,'REPORTS',reports),patch.object(manage,'ENGLISH',Path(d)/'none'):
                (roman/'episode_003.srt').write_text(ROMAN+'2\n00:00:02,500 --> 00:00:04,000\nShukriya\n\n',encoding='utf-8')
                self.assertFalse(manage.validate(roman,source))
                report=json.loads((reports/'validation.json').read_text(encoding='utf-8'))
                self.assertEqual((report['validated'],report['without_original']),(2,1))
                for broken in ('2\n00:00:01,500 --> 00:00:04,000\nShukriya\n\n',   # overlaps cue 1
                               '3\n00:00:02,500 --> 00:00:04,000\nShukriya\n\n',   # skips number 2
                               '2\n00:00:02,500 --> 00:00:04,000\nشکریہ\n\n',      # Urdu letters left
                               '2\n00:00:02,500 --> 00:00:04,000\nShukriya\nbhai\n\n'):  # two lines
                    (roman/'episode_003.srt').write_text(ROMAN+broken,encoding='utf-8')
                    self.assertTrue(manage.validate(roman,source),broken)

    def test_pacing_leaves_finished_episodes_alone_but_not_stale_ones(self):
        with tempfile.TemporaryDirectory(dir=TEST_TEMP) as d:
            source,roman,cache=self.folders(Path(d))
            (roman/'episode_003.srt').write_text(ROMAN,encoding='utf-8')
            final=(roman/'episode_003.srt').read_bytes()
            with patch.object(manage,'ALIGNMENT',cache),patch.object(manage,'REPORTS',Path(d)/'reports'),patch.object(manage,'ROOT',Path(d)):
                # Episode 1 has its cache and is paced; episode 3 has nothing to pace from and stays as it is.
                self.assertFalse(manage.pace(roman,source))
                self.assertFalse(manage.pace(roman,source,check=True))
                self.assertEqual((roman/'episode_003.srt').read_bytes(),final)
                # An original SRT that no cache was made from is still work to do.
                (source/'episode_003.srt').write_text(SOURCE,encoding='utf-8')
                self.assertTrue(manage.pace(roman,source,check=True))
                with self.assertRaisesRegex(ValueError,'episode_003'):
                    manage.pace(roman,source)

class RomanizeTests(unittest.TestCase):
    def test_arabic_ligatures_become_ordinary_words(self):
        text=romanize.expanded('ہمارا رسول ﷺ سب')
        self.assertEqual(romanize.WORD.sub('',text).split(),[])
        self.assertEqual(len(romanize.WORD.findall(text)),7)
        self.assertEqual(romanize.expanded('Hello اور [UH]'),'Hello اور [UH]')

    def test_finished_episode_needs_no_source(self):
        with tempfile.TemporaryDirectory(dir=TEST_TEMP) as d:
            source,output=Path(d)/'source',Path(d)/'roman'
            source.mkdir();output.mkdir()
            (output/'episode_001.srt').write_text(ROMAN,encoding='utf-8')
            (source/'episode_002.srt').write_text(SOURCE,encoding='utf-8')
            self.assertEqual(romanize.pending(source,output,'1',False),([],1))
            self.assertEqual(romanize.pending(source,output,'1,2',False),([source/'episode_002.srt'],1))
            self.assertEqual(romanize.pending(source,output,None,False),([source/'episode_002.srt'],0))
            with self.assertRaises(ValueError):romanize.pending(source,output,'1',True)
            with self.assertRaises(ValueError):romanize.pending(source,output,'3',False)
            self.assertEqual(romanize.pending(Path(d)/'gone',output,None,False),([],0))

# Stands in for each step of scripts/add-episode.sh: notes how it was called and makes the subtitles the real step would.
STUB='''#!/usr/bin/env bash
set -euo pipefail
step="$(basename "$(dirname "$0")")";args="$*";first="${1:-}";episodes=''
echo "$step $args" >> "$LOG"
while (($#));do [[ "$1" == --episodes ]] && episodes="$2";shift;done
make(){ local n;for n in ${episodes//,/ };do echo made > "$1/episode_$(printf '%03d' "$n").srt";done; }
case "$step" in
    03-download-audio)
        name="episode_$(printf '%03d' "$first")"
        [[ -f "transcripts-english/$name.srt" ]] || echo downloaded > "$name.mp3"
        ;;
    05-romanize) [[ "$args" == *--alignment* ]] || make transcripts-urdu-roman ;;
    06-format) [[ "$args" != *--translate* ]] || make transcripts-english ;;
    07-validate) exit "${VALIDATE:-0}" ;;
esac
'''

@unittest.skipUnless(os.name=='posix' and shutil.which('bash'),'needs Bash')
class AddEpisodeTests(unittest.TestCase):
    """scripts/add-episode.sh in a made-up repository whose episode 243 is finished, each step stood in for by STUB."""
    def setUp(self):
        temp=tempfile.TemporaryDirectory(dir=TEST_TEMP);self.addCleanup(temp.cleanup)
        self.root=root=Path(temp.name)
        for path in ('scripts/add-episode.sh','scripts/.shared/common.sh'):
            (root/path).parent.mkdir(parents=True,exist_ok=True);shutil.copy(HERE.parents[2]/path,root/path)
        for step in ('scripts/03-download-audio','scripts/04-transcribe','scripts/05-romanize','scripts/06-format','scripts/07-validate','ganji-model','app'):
            (root/step).mkdir(parents=True,exist_ok=True);(root/step/'run.sh').write_text(STUB,encoding='utf-8')
        for folder in ('transcripts-urdu-roman','transcripts-english'):
            (root/folder).mkdir();(root/folder/'episode_243.srt').write_text('made',encoding='utf-8')

    def add_episode(self,*arguments,validate='0',env=None):
        """Runs it; returns how it went and the steps it ran. The steps are stubs, so setup is not checked."""
        log=self.root/'steps.log';log.unlink(missing_ok=True)
        env=env or dict(os.environ,GANJI_SKIP_SETUP_CHECK='1')
        done=subprocess.run(['bash','scripts/add-episode.sh',*arguments],cwd=self.root,capture_output=True,text=True,
                            stdin=subprocess.DEVNULL,env=dict(env,LOG=str(log),VALIDATE=validate))
        return done,[line.strip() for line in log.read_text(encoding='utf-8').splitlines()] if log.exists() else []

    def test_unfinished_setup_stops_before_any_step(self):
        (self.root/'episode_244.mp3').write_bytes(b'audio')
        home=self.root/'home';home.mkdir()
        hidden=('GANJI_PYTHON','CRISPER_PYTHON','CRISPER_MODEL','GANJI_SKIP_SETUP_CHECK','HF_HOME','HF_HUB_CACHE','CRISPERWHISPER_CACHE',
                'CALLER_DIR','SETUP_COMMAND')
        env={k:v for k,v in os.environ.items() if k not in hidden}
        done,steps=self.add_episode(env=dict(env,HOME=str(home)))
        self.assertEqual(done.returncode,1)
        self.assertEqual(steps,[])
        self.assertIn('Setup is not finished',done.stderr)
        self.assertIn('the Roman Urdu model is not downloaded',done.stderr)
        self.assertIn('bash scripts/01-setup/run.sh',done.stderr)
        self.assertTrue((self.root/'episode_244.mp3').exists())

    def test_new_audio_becomes_subtitles_then_goes(self):
        url='https://www.youtube.com/watch?v=video244'
        done,steps=self.add_episode('244',url)
        self.assertEqual(done.returncode,0,done.stderr)
        self.assertEqual(steps,[f'03-download-audio 244 {url}','04-transcribe --episodes 244','05-romanize --episodes 244',
            '06-format --episodes 244 --fill --loops --no-pace','05-romanize --alignment --episodes 244',
            '06-format --episodes 244 --skip-align','06-format --translate --episodes 244','07-validate --episodes 244',
            'ganji-model label','app'])
        self.assertFalse((self.root/'episode_244.mp3').exists())
        self.assertTrue((self.root/'transcripts-english'/'episode_244.srt').is_file())

    def test_audio_stays_until_the_subtitles_pass_the_check(self):
        (self.root/'episode_244.mp3').write_bytes(b'audio')
        done,steps=self.add_episode(validate='1')
        self.assertNotEqual(done.returncode,0)
        self.assertEqual(steps[0],'04-transcribe --episodes 244')
        self.assertTrue((self.root/'episode_244.mp3').exists())
        # Run again: the subtitles are made, so they are only checked before the audio goes.
        done,steps=self.add_episode()
        self.assertEqual(done.returncode,0,done.stderr)
        self.assertEqual(steps,['07-validate --episodes 244','ganji-model label','app'])
        self.assertFalse((self.root/'episode_244.mp3').exists())

    def test_an_episode_with_both_subtitles_is_never_made_again(self):
        (self.root/'episode_243.mp3').write_bytes(b'audio put back by hand')
        done,steps=self.add_episode()
        self.assertEqual(done.returncode,0,done.stderr)
        self.assertEqual(steps,['07-validate --episodes 243','ganji-model label','app'])
        self.assertFalse((self.root/'episode_243.mp3').exists())

    def test_nothing_new(self):
        done,steps=self.add_episode()
        self.assertEqual(done.returncode,0,done.stderr)
        self.assertEqual(steps,['ganji-model label','app'])
        self.assertIn('No new episode',done.stdout)

    def test_chosen_episodes_need_their_audio_in_the_root_folder(self):
        done,steps=self.add_episode('--episodes','244')
        self.assertEqual(done.returncode,1)
        self.assertIn('episode_244.mp3',done.stderr)
        self.assertEqual(steps,[])
        (self.root/'episode_244.mp3').write_bytes(b'audio')
        done,steps=self.add_episode('--episodes','244')
        self.assertEqual(done.returncode,0,done.stderr)
        self.assertEqual(steps[0],'04-transcribe --episodes 244')
        self.assertFalse((self.root/'episode_244.mp3').exists())

    def test_an_episode_without_questions_is_named_again_last(self):
        url='https://www.youtube.com/watch?v=video244'
        done,_=self.add_episode('244',url)
        self.assertEqual(done.returncode,0,done.stderr)
        end=done.stdout[done.stdout.index('=== Done'):]
        self.assertIn('Episode 244 has no questions yet',end)
        self.assertTrue(end.rstrip().endswith(f'add-episode.sh 244 "{url}"'),end)
        self.assertNotIn('label --review',end)
        # Audio resumed without a URL: the kept download metadata names the video, and an episode with questions is reviewed.
        index=self.root/'docs'/'episode-index.md';index.parent.mkdir(exist_ok=True)
        index.write_text('<summary><strong>Episode 245</strong></summary>\n',encoding='utf-8')
        for n in (245,246):(self.root/f'episode_{n}.mp3').write_bytes(b'audio')
        kept=self.root/'.cache'/'downloads';kept.mkdir(parents=True)
        (kept/'episode_246.info.json').write_text('{"id": "v246", "webpage_url": "https://www.youtube.com/watch?v=v246"}',encoding='utf-8')
        done,_=self.add_episode()
        self.assertEqual(done.returncode,0,done.stderr)
        end=done.stdout[done.stdout.index('=== Done'):]
        self.assertIn('label --review --episodes 245\n',end)
        self.assertNotIn('Episode 245 has no questions',end)
        self.assertNotIn('Episode 244',end)
        self.assertTrue(end.rstrip().endswith('add-episode.sh 246 "https://www.youtube.com/watch?v=v246"'),end)

    def test_a_placeholder_or_a_lone_url_gets_the_next_free_number(self):
        url='https://www.youtube.com/watch?v=video244'
        for arguments,problem in ((('EPISODE_NUMBER',url),'EPISODE_NUMBER is not an episode number'),
                                  ((url,),'The episode number is missing')):
            with self.subTest(arguments=arguments):
                done,steps=self.add_episode(*arguments)
                self.assertEqual(done.returncode,2)
                self.assertEqual(steps,[])
                self.assertIn(problem,done.stderr)
                self.assertIn(f'add-episode.sh 244 "{url}"',done.stderr)

    def test_the_next_free_number_counts_the_index_audio_and_downloads(self):
        for path,text,expected in (('docs/episode-index.md','<summary><strong>Episode 244</strong></summary>\n',245),
                                   ('episode_245.mp3','audio',246),('.cache/downloads/episode_246.info.json','{}',247)):
            with self.subTest(path=path):
                (self.root/path).parent.mkdir(parents=True,exist_ok=True);(self.root/path).write_text(text,encoding='utf-8')
                done,_=self.add_episode('NUMBER','https://youtu.be/v')
                self.assertIn(f'The next free number is {expected}:',done.stderr)

if __name__=='__main__':unittest.main()
