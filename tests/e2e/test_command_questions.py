"""Answer a real shell command using only the ID projected onto the Web card."""
import json
import shlex
import subprocess

from wish_test.server import ServerTestCase
from . import ROOT, WEB
from .proxy import WebServeFixture


class CommandQuestionTests(ServerTestCase):
    def test_command_question_cards(self):
        settings = self.api('GET', '/api/config')
        settings['config']['defaults'].update(provider='mock', model='simple-command')
        settings['config']['providers']['mock']['models'] = {'simple-command': {}}
        self.api('PUT', '/api/config', settings)
        web = WebServeFixture(self)
        for mode in ('now', 'later', 'skip'):
            with self.subTest(mode=mode):
                sid = self.create(model='simple-command', shell=True)
                url = f'/api/sessions/{sid}'
                form = {'questions': [{'type': 'choice', 'question': 'Where?', 'options': ['Here', 'There']}]}
                if mode == 'later':
                    form['timeout_seconds'] = 1
                command = 'wish ask_user --json ' + shlex.quote(json.dumps(form))
                self.api('POST', url+'/input', {'text': command}, expected=202)
                if mode == 'later':
                    self.wait_finished(sid, drain_queue=True)
                [pending] = self.wait_question(sid)
                result = subprocess.run(['node', str(ROOT/'run.mjs'), 'script', 'e2e/check-command-questions.mjs',
                                         web.url, sid, mode], cwd=WEB, text=True, capture_output=True, timeout=45)
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                self.assertEqual(self.wait_finished(sid, drain_queue=True)['status']['pending_questions'], [])
                [decision] = [e for e in self.application_events(sid) if e['type'] == 'command_question_finished']
                self.assertEqual(decision['question_id'], pending['call_id'])
                self.assertEqual(decision['status'], {'now':'answered', 'later':'timed_out', 'skip':'skipped'}[mode])
