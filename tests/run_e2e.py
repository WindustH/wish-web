#!/usr/bin/env python3
"""Run production browser scenarios against Wish App's isolated server fixtures."""
import argparse
import os
from pathlib import Path
import shutil
import sys
import unittest

ROOT = Path(__file__).resolve().parent


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--list', action='store_true')
    parser.add_argument('-k', help='Select IDs containing this substring')
    args = parser.parse_args()
    app = Path(os.environ.get('WISH_APP_REPO', ROOT.parents[1] / 'wish-app')).resolve()
    if not (app / 'tests/wish_test/server.py').is_file():
        parser.error('Set WISH_APP_REPO to a Wish App checkout containing tests/wish_test/')
    os.environ['WISH_APP_REPO'] = str(app)
    sys.path.insert(0, str(app / 'tests'))
    if not args.list:
        chrome = os.environ.get('CHROME') or next((shutil.which(c) for c in
            ('google-chrome-stable', 'google-chrome', 'chromium') if shutil.which(c)), None)
        if not chrome or not shutil.which(chrome) or not shutil.which('node') or not shutil.which('ffmpeg'):
            parser.error('Install Chrome, Node and ffmpeg (CHROME overrides the browser path)')
        os.environ['CHROME'] = chrome
    loader = unittest.TestLoader()
    if args.k:
        loader.testNamePatterns = [f'*{args.k}*']
    suite = loader.discover(str(ROOT / 'e2e'), top_level_dir=str(ROOT))
    if loader.errors:
        parser.exit(1, '\n'.join(loader.errors))
    if not suite.countTestCases():
        parser.error('No tests selected')
    if args.list:
        def show(node):
            if isinstance(node, unittest.TestSuite):
                for child in node:
                    show(child)
            else:
                print(node.id())
        show(suite)
        return 0
    return 0 if unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful() else 1


if __name__ == '__main__':
    sys.exit(main())
