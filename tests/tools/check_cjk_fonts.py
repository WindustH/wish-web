#!/usr/bin/env python3
"""Verify the generated CJK WOFF2 shards after running wish-web's fonts.py."""

import argparse
import os
from pathlib import Path

from fontTools.ttLib import TTFont


def main():
    web = Path(os.environ.get('WISH_WEB_REPO', Path(__file__).resolve().parents[2]))
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', nargs='?', type=Path, default=web / 'src/generated/fonts')
    directory = parser.parse_args().directory
    for family in ('sarasa', 'maple'):
        shards = sorted((directory / family).glob('*.woff2'))
        if not shards:
            parser.error(f'{directory / family}: build the fonts first')
        for path in shards:
            with TTFont(path, lazy=True) as font:
                zones = font['maxp'].maxZones
                if zones not in (1, 2):
                    parser.error(f'{path}: maxp.maxZones={zones}, expected 1 or 2')
                if 'gasp' in font and max(font['gasp'].gaspRange, default=-1) != 0xFFFF:
                    parser.error(f'{path}: gasp has no final 0xFFFF sentinel')
        size = sum(path.stat().st_size for path in shards)
        print(f'{family}: {len(shards)} valid maxp/gasp tables in {size} bytes of WOFF2')


if __name__ == '__main__':
    main()
