"""Stage and publish immutable Trader-Archives content from its public GitHub branch."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import errno
import fcntl
import hashlib
from http.client import IncompleteRead
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import sys
import tempfile
from time import sleep
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen

from academy_sync_content import build_pages, catalog_from_index


REPOSITORY = 'suoha888/Trader-Archives'
API = f'https://api.github.com/repos/{REPOSITORY}'
RAW = f'https://raw.githubusercontent.com/{REPOSITORY}'
SHA = re.compile(r'[0-9a-f]{40}')
RELEASE_NAME = re.compile(fr'{SHA.pattern}(?:\.[a-z0-9_-]+)?')
SLUG = re.compile(r'[a-z0-9][a-z0-9_-]{0,63}')
IMAGES = {'.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.ico'}
ASSETS = IMAGES | {'.md', '.txt', '.json', '.csv', '.pdf'}
SUPPORT = ('library.css', 'library.js', 'reader.css', 'reader-ui.js', 'reader-sync.js')
ICONS = ('favicon.ico', 'images/favicon.png', 'images/apple-touch-icon.png', 'images/suoha_avatar.jpg')


def read_url(url, max_bytes):
    request = Request(url, headers={'User-Agent': 'Books-Trader-Academy-Sync'})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=25) as response:
                data = response.read(max_bytes + 1)
            break
        except HTTPError as error:
            if attempt == 2 or error.code != 429 and not 500 <= error.code < 600:
                raise
        except (URLError, TimeoutError, ConnectionError, IncompleteRead):
            if attempt == 2:
                raise
        sleep(2 ** attempt)
    if len(data) > max_bytes:
        raise ValueError(f'Unexpected response size from {url}')
    return data


def read_api(path):
    return json.loads(read_url(API + path, 16 * 1024 * 1024))


def safe_path(value):
    path = PurePosixPath(value)
    return (not path.is_absolute() and path.parts and str(path) == value
            and not any(part.startswith('.') for part in path.parts)
            and '\\' not in value and not any(ord(char) < 32 for char in value))


def read_tree(tree_sha):
    tree = read_api(f'/git/trees/{tree_sha}?recursive=1')
    if tree.get('sha') != tree_sha or tree.get('truncated') or not isinstance(tree.get('tree'), list):
        raise ValueError('GitHub returned an incomplete or mismatched source tree')
    blobs = {}
    for entry in tree['tree']:
        if entry['type'] != 'blob' or entry['mode'] not in ('100644', '100755'):
            continue
        path, sha, size = entry['path'], entry['sha'], entry['size']
        if not safe_path(path):
            continue
        if not SHA.fullmatch(sha) or not isinstance(size, int) or size < 0 or path in blobs:
            raise ValueError(f'Invalid GitHub source tree entry {path!r}')
        blobs[path] = (sha, size)
    return blobs


def git_blob_sha(data):
    digest = hashlib.sha1(f'blob {len(data)}\0'.encode())
    digest.update(data)
    return digest.hexdigest()


def load_manifest(directory):
    path = directory / 'source-manifest.json'
    if not path.is_file():
        return {}
    manifest = json.loads(path.read_text(encoding='utf-8'))
    return manifest if manifest.get('repository') == REPOSITORY else {}


def prior_files(active, manifest):
    files = {}
    for record in manifest.get('files', []):
        path = record['path']
        if not safe_path(path):
            continue
        root = active.parent / 'source' if record.get('storage') == 'private' else active
        source_path = record.get('sourcePath', path)
        if 'sourcePath' not in record and path.endswith('/index.html'):
            # The original full-tree manifest lists the upstream path, while Books serves adapted pages.
            path = '_source/' + path
        files[source_path] = (root / path, record)
    return files


def stage_blob(revision, path, blob, destination, old, verify_reuse):
    sha, size = blob
    destination.parent.mkdir(parents=True, exist_ok=True)
    if path in old:
        candidate, record = old[path]
        if (record.get('gitBlobSha', record.get('sha')) == sha and record.get('bytes') == size
                and not candidate.is_symlink() and candidate.is_file() and candidate.stat().st_size == size):
            digest = record.get('sha256', '')
            if verify_reuse:
                data = candidate.read_bytes()
                digest = hashlib.sha256(data).hexdigest() if git_blob_sha(data) == sha else ''
            if re.fullmatch(r'[0-9a-f]{64}', digest):
                try:
                    os.link(candidate, destination)
                except OSError as error:
                    if error.errno not in (errno.EXDEV, errno.EPERM, errno.EACCES):
                        raise
                    shutil.copyfile(candidate, destination)
                return digest, True
    if size > 100 * 1024 * 1024:
        raise ValueError(f'GitHub source file is too large: {path}')
    data = read_url(f'{RAW}/{revision}/{quote(path, safe="/")}', size)
    if len(data) != size or git_blob_sha(data) != sha:
        raise ValueError(f'Git blob does not match the pinned source tree: {path}')
    destination.write_bytes(data)
    return hashlib.sha256(data).hexdigest(), False


def copy_support(active, shell, public):
    for path in (*SUPPORT, *ICONS):
        target = public / path
        if target.is_file():
            continue
        source = shell / path
        if not source.is_file():
            source = active / path
        if path in ICONS and not source.is_file():
            continue
        if not source.is_file():
            raise ValueError(f'Missing Books support file {path}')
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)


def verify_pages(public, people, revision):
    catalog = json.loads((public / 'catalog.json').read_text(encoding='utf-8'))
    manifest = json.loads((public / 'import-manifest.json').read_text(encoding='utf-8'))
    slugs = [person['slug'] for person in people]
    if (manifest.get('repository') != REPOSITORY or manifest.get('commit') != revision
            or [person['slug'] for person in catalog] != slugs
            or sorted(item['slug'] for item in manifest['readers']) != sorted(slugs)):
        raise ValueError('Generated catalog or reader manifest does not match the pinned source')
    for path in ('index.html', *(f'{slug}/index.html' for slug in slugs)):
        if (public / path).stat().st_size == 0:
            raise ValueError(f'Empty generated page {path}')


def build_release(stage, active, shell, revision, tree_sha, manifest, first_run):
    public = stage / 'public'
    source = stage / 'source'
    public.mkdir()
    source.mkdir(mode=0o700)
    blobs = read_tree(tree_sha)
    old = prior_files(active, manifest)

    def put(path, storage):
        sha, size = blobs[path]
        directory = source if storage == 'private' else public
        sha256, reused = stage_blob(revision, path, (sha, size), directory / path, old, first_run)
        return {'path': path, 'sourcePath': path, 'storage': storage,
                'bytes': size, 'gitBlobSha': sha, 'sha256': sha256}, reused

    if 'index.html' not in blobs or 'LICENSE' not in blobs:
        raise ValueError('Upstream catalog and MIT LICENSE are required')
    records = [put('index.html', 'private'), put('LICENSE', 'public')]
    license_text = (public / 'LICENSE').read_text(encoding='utf-8')
    if not all(notice in license_text for notice in ('MIT License', 'Permission is hereby granted', 'THE SOFTWARE IS PROVIDED "AS IS"')):
        raise ValueError('Upstream LICENSE is no longer the expected MIT license')

    available = {path.split('/')[0] for path in blobs
                 if path.count('/') == 1 and path.endswith('/index.html') and SLUG.fullmatch(path.split('/')[0])}
    people = catalog_from_index((source / 'index.html').read_text(encoding='utf-8'), available)
    slugs = {person['slug'] for person in people}
    if not slugs or len(slugs) != len(people) or not slugs <= available:
        raise ValueError('Upstream catalog has missing or duplicate reader pages')

    jobs = [(f'{slug}/index.html', 'private') for slug in sorted(slugs)]
    for path in sorted(blobs):
        root, _, _ = path.partition('/')
        ext = PurePosixPath(path).suffix.lower()
        if path.startswith('coolish/trades/'):
            continue
        if ((root in slugs and '/' in path and ext in ASSETS)
                or (root == 'images' and ext in IMAGES) or path == 'favicon.ico'):
            jobs.append((path, 'public'))
    with ThreadPoolExecutor(max_workers=8) as pool:
        records.extend(pool.map(lambda job: put(*job), jobs))

    copy_support(active, shell, public)
    published_at = datetime.now(timezone.utc).isoformat(timespec='seconds')
    build_pages(source, public, active, people, revision, published_at)
    verify_pages(public, people, revision)
    files = sorted((record for record, _ in records), key=lambda item: item['sourcePath'])
    source_manifest = {'repository': REPOSITORY, 'commit': revision, 'tree': tree_sha,
                       'verifiedAt': published_at, 'publishedAt': published_at, 'mount': 'academy',
                       'readers': sorted(slugs), 'files': files, 'totalBytes': sum(item['bytes'] for item in files)}
    (public / 'source-manifest.json').write_text(json.dumps(source_manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return {'readers': len(slugs), 'assets': len(files), 'reused': sum(reused for _, reused in records)}


def update_pointer(state, name, release):
    temporary = state / f'.{name}'
    temporary.unlink(missing_ok=True)
    temporary.symlink_to(release.relative_to(state))
    os.replace(temporary, state / name)


def prune_releases(releases, keep):
    for release in releases.iterdir():
        if release not in keep and RELEASE_NAME.fullmatch(release.name) and release.is_dir() and not release.is_symlink():
            shutil.rmtree(release)


def synchronize(state, baseline, shell):
    releases = state / 'releases'
    releases.mkdir(exist_ok=True)
    current = state / 'current'
    first_run = not current.is_symlink()
    active = baseline if first_run else current.resolve(strict=True)
    if not first_run and (active.parent.parent != releases or active.name != 'public'):
        raise ValueError('Current academy pointer is outside its releases directory')
    manifest = load_manifest(active)
    head = read_api('/commits/main')
    revision, tree_sha = head['sha'], head['commit']['tree']['sha']
    if not SHA.fullmatch(revision) or not SHA.fullmatch(tree_sha):
        raise ValueError('Invalid upstream commit or tree identifier')
    result = {'repository': REPOSITORY, 'checkedSha': revision}
    support_matches = all(not (shell / path).is_file()
                          or (active / path).is_file() and (shell / path).read_bytes() == (active / path).read_bytes()
                          for path in SUPPORT)
    if not first_run and manifest.get('commit') == revision and support_matches:
        return {**result, 'status': 'unchanged', 'publishedSha': revision}

    for abandoned in releases.glob('.stage-*'):
        if abandoned.is_dir() and not abandoned.is_symlink():
            shutil.rmtree(abandoned)
    with tempfile.TemporaryDirectory(prefix='.stage-', dir=releases) as temporary:
        stage = Path(temporary)
        counts = build_release(stage, active, shell, revision, tree_sha, manifest, first_run)
        release = releases / revision
        # A local shell update can generate a second release of the same upstream commit.
        if release.exists():
            release = releases / f'{revision}.{stage.name.removeprefix(".stage-")}'
        stage.chmod(0o755)
        stage.rename(release)

    if not first_run:
        update_pointer(state, 'previous', active)
    update_pointer(state, 'current', release / 'public')
    try:
        prune_releases(releases, {release, active.parent})
    except OSError as error:
        print(f'Could not remove an old academy release: {error}', file=sys.stderr)
    return {**result, 'status': 'published', 'publishedSha': revision, **counts}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--state', type=Path, required=True)
    parser.add_argument('--baseline', type=Path, required=True)
    parser.add_argument('--shell', type=Path, required=True)
    args = parser.parse_args()
    state = args.state.resolve()
    state.mkdir(parents=True, exist_ok=True)
    try:
        with (state / '.sync.lock').open('a') as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                print(json.dumps({'status': 'busy', 'repository': REPOSITORY}))
                return 0
            result = synchronize(state, args.baseline, args.shell)
    except Exception as error:
        print(json.dumps({'status': 'failed', 'repository': REPOSITORY, 'error': str(error)}), file=sys.stderr)
        return 1
    print(json.dumps(result))
    return 0


if __name__ == '__main__':
    sys.exit(main())
