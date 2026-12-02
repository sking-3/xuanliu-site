"""Compare handwritten public UI source bytes with a Git baseline."""

import argparse
from collections import Counter
from pathlib import Path, PurePosixPath
import subprocess


ROOT = Path(__file__).resolve().parent.parent
EXTENSIONS = {'.html', '.css', '.js', '.mjs'}
NON_UI = {
    '.github', '_source', 'audit', 'docs', 'node_modules', 'private-follow',
    'scripts', 'server', 'tools', 'vendor', 'work',
}


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT).decode()


def is_source(name):
    path = PurePosixPath(name)
    if path.suffix not in EXTENSIONS or path.parts[0] in NON_UI:
        return False
    if 'vendor' in path.parts or name == 'trader/replay-seed.js':
        return False
    if len(path.parts) == 3 and path.parts[0] == 'academy' and path.name == 'index.html':
        return False
    return not name.endswith(('.test.mjs', '.test.js'))


def revision_sources(revision):
    result = Counter()
    for row in git('ls-tree', '-r', '-l', '-z', revision).split('\0'):
        if not row:
            continue
        metadata, name = row.split('\t', 1)
        if is_source(name):
            result[PurePosixPath(name).suffix] += int(metadata.split()[-1])
    return result


def working_sources():
    result = Counter()
    names = set(git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0'))
    for name in names:
        if is_source(name) and (local := ROOT / name).is_file():
            result[local.suffix] += local.stat().st_size
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('baseline', help='Git revision before the change')
    parser.add_argument('--after', help='compare another Git revision instead of the worktree')
    args = parser.parse_args()
    before = revision_sources(args.baseline)
    after = revision_sources(args.after) if args.after else working_sources()
    for kind in sorted(EXTENSIONS):
        print(f'{kind:5} {before[kind]:>10,} → {after[kind]:>10,}')
    original, current = sum(before.values()), sum(after.values())
    print(f'Total {original:,} → {current:,} bytes ({(1 - current / original) * 100:.2f}% smaller)')


if __name__ == '__main__':
    main()
