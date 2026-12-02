"""Render public Trader-Archives content without running upstream scripts."""

from datetime import datetime, timedelta, timezone
import filecmp
import hashlib
import json
import posixpath
import re
from urllib.parse import quote, unquote, urlsplit, urlunsplit

from bs4 import BeautifulSoup

from build_trader_academy import hub, shared_head, shell, esc, READER_UI_VERSION


REPO = 'suoha888/Trader-Archives'
ORIGINAL = 'https://suoha888.github.io/Trader-Archives/'
SLUG = re.compile(r'[a-z0-9][a-z0-9_-]{0,63}')
IMAGE = re.compile(r'\.(?:avif|gif|ico|jpe?g|png|webp)$', re.I)
DATA_IMAGE = re.compile(r'data:image/(?:avif|gif|jpe?g|png|webp);base64,[a-z0-9+/=\s]+', re.I)
READER_CSP = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
              "img-src 'self' data:; frame-src 'self'; connect-src 'self'; "
              "base-uri 'none'; form-action 'none'")


def relative_path(value, base=''):
    parts = urlsplit(value.strip())
    if parts.scheme or parts.netloc or parts.path.startswith('/'):
        return None
    path = unquote(parts.path)
    if not path or path.startswith('/') or '\\' in path or any(ord(char) < 32 for char in path):
        return None
    joined = posixpath.normpath(posixpath.join(base, path))
    return None if joined.startswith('../') or joined == '..' else joined


def catalog_from_index(index_text, available_slugs):
    available = {slug for slug in available_slugs if SLUG.fullmatch(slug)}
    doc = BeautifulSoup(index_text, 'html.parser')
    people = []
    seen = set()
    for card in doc.select('.kol-card:not(.card-future)'):
        link = card.select_one('.kol-actions a[href]')
        slug = relative_path(link['href']) if link else None
        if slug and slug.endswith('/index.html'):
            slug = slug.removesuffix('/index.html')
        if slug not in available or slug == 'laoemo':
            continue
        if slug in seen:
            raise ValueError(f'Duplicate upstream reader: {slug}')
        get = lambda selector: card.select_one(selector).get_text(' ', strip=True)
        avatar = card.select_one('img[src]')['src']
        if not DATA_IMAGE.fullmatch(avatar):
            avatar = relative_path(avatar)
            if not avatar or not IMAGE.search(avatar):
                raise ValueError(f'Invalid avatar path for {slug}')
        people.append(dict(slug=slug, name=get('.kol-name'), handle=get('.kol-handle'),
                           title=get('.kol-book-title'), focus=get('.kol-card-ribbon').lstrip('🔥 '),
                           description=get('.kol-summary'), avatar=avatar,
                           tags=[tag.get_text(' ', strip=True) for tag in card.select('.kol-tag') if 'RAG' not in tag.text],
                           stats=[tag.get_text(' ', strip=True) for tag in card.select('.kol-key-stats > div')], kind='trader'))
        seen.add(slug)
    if not people:
        raise ValueError('Upstream trading catalog is empty')
    if 'laoemo' in available:
        people.append(dict(slug='laoemo', name='老恶魔', handle='交易专著', title='《老恶魔谈合约》',
                           focus='合约交易 · 完整典藏', description='完整阅读《老恶魔谈合约》，浏览原有章节并下载高清 PDF。',
                           avatar='laoemo/images/laoemo_profile.jpg', tags=['合约交易', '章节阅读', '高清 PDF'],
                           stats=['完整典藏', 'PDF 下载'], kind='book'))
    return people


def reader_link(value, slug, readers, stage):
    if value.startswith('#'):
        return value if not re.search(r'%(?![0-9a-fA-F]{2})', value) and '\ufffd' not in unquote(value) else None
    if value.startswith(ORIGINAL):
        value = '../' + value.removeprefix(ORIGINAL)
    parts = urlsplit(value)
    if parts.scheme in ('http', 'https') and parts.hostname and not parts.username and not parts.password:
        return value
    path = relative_path(value, slug)
    if path in ('.', 'index.html'):
        return '../index.html'
    if path in readers:
        path += '/index.html'
    if not path:
        return None
    if path.removesuffix('/index.html') in readers or (
            (IMAGE.search(path) or path.endswith(('.pdf', '.json'))) and (stage / path).is_file()):
        return urlunsplit(('', '', quote(posixpath.relpath(path, slug)), parts.query, parts.fragment))
    fallback = urlsplit(ORIGINAL + quote(path) + ('/' if parts.path.endswith('/') else ''))
    return fallback._replace(query=parts.query, fragment=parts.fragment).geturl()


def original_link(doc, slug, section=''):
    link = doc.new_tag('a', href=f'{ORIGINAL}{slug}/{section}', target='_blank', rel='noopener noreferrer')
    link.string = '查看原站资料 ↗'
    return link


def wrap_details(doc, summary, content):
    details = doc.new_tag('details')
    summary.name = 'summary'
    summary.attrs.pop('type', None)
    content.attrs.pop('hidden', None)
    content.attrs.pop('style', None)
    content.attrs['class'] = [name for name in content.get('class', []) if name != 'hidden']
    content.replace_with(details)
    details.append(summary.extract())
    details.append(content)


def adapt_reader(raw, person, readers, revision, stage):
    slug, name = person['slug'], person['name']
    doc = BeautifulSoup(raw, 'html.parser')
    if not doc.head or not doc.body or not doc.title:
        raise ValueError(f'Missing document structure in {slug}')
    source_scripts = '\n'.join(tag.string or '' for tag in doc.select('script:not([src])'))
    meta = re.search(r'(?m)^\s*const KOL_META\s*=\s*', source_scripts)
    options = json.JSONDecoder().raw_decode(source_scripts[meta.end():])[0] if meta else {}
    for tag in doc.select('script, base, link, meta[http-equiv], iframe, object, embed, form, '
                          '.ai-fab, .ai-drawer, .ai-drawer-overlay, .img-modal, .image-modal'):
        tag.decompose()
    for tag in doc.find_all(True):
        for key in tuple(tag.attrs):
            if key.startswith('on') or key in ('autofocus', 'ping', 'srcset', 'formaction', 'srcdoc', 'xlink:href'):
                del tag[key]
        for key in ('src', 'poster'):
            if key not in tag.attrs:
                continue
            value = tag[key].strip()
            path = relative_path(value, slug)
            if not DATA_IMAGE.fullmatch(value) and not (path and IMAGE.search(path) and (stage / path).is_file()):
                del tag[key]
        if tag.has_attr('href'):
            href = reader_link(tag['href'].strip(), slug, readers, stage)
            if href is None:
                del tag['href']
            else:
                tag['href'] = href
                if href.startswith('http'):
                    tag['rel'] = 'noopener noreferrer'
    for button in doc.select('.toc-vol-btn'):
        group = button.parent
        group.name = 'details'
        group['open'] = ''
        group.attrs['class'] = [name for name in group.get('class', []) if name != 'collapsed']
        button.name = 'summary'
        for key in ('type', 'aria-expanded', 'aria-controls'):
            button.attrs.pop(key, None)
    for button in doc.select('.expand-tweets-btn'):
        drawer = button.find_next_sibling(class_='extra-tweets-drawer')
        if drawer:
            wrap_details(doc, button, drawer)
    for button in doc.select('.int-toggle-btn[data-target]'):
        drawer = doc.find(id=button['data-target'])
        if drawer:
            wrap_details(doc, button, drawer)
    for button in doc.select('.jump-archive-btn'):
        button.name = 'a'
        button.attrs.pop('type', None)
        button['href'] = '#archive-browser'
    for button in doc.select('.toc-all-btn, .sidebar-search, #sidebarSearchInput, .int-close-sm, .int-collapse-bottom'):
        button.decompose()
    for image in doc.select('img.tw-img[src]'):
        if not image.find_parent('a') and not image['src'].startswith('data:'):
            image.wrap(doc.new_tag('a', href=image['src'], target='_blank', rel='noopener noreferrer'))
    posts = doc.select_one('#archive-browser')
    post_file = options.get('tweetsJsonUrl')
    if posts and isinstance(post_file, str) and re.fullmatch(r'data/[a-z0-9_-]+_tweets\.json', post_file) and (stage / slug / post_file).is_file():
        posts['data-academy-posts'] = post_file
        title = posts.find(['h2', 'h3'], recursive=False) or posts.find(['h2', 'h3'])
        title_text = title.get_text(' ', strip=True) if title else '原文档案'
        posts.clear()
        heading = doc.new_tag('h2')
        heading.string = title_text
        posts.append(heading)
        posts.append(BeautifulSoup('<form role="search"><label>检索原文 <input id="academy-post-search" type="search" autocomplete="off"></label>'
                                   '<button type="submit">搜索</button></form><p id="archiveStatus" aria-live="polite"></p>'
                                   '<div id="archiveResults"></div><button type="button" id="academy-post-more" hidden>查看更多原文</button>', 'html.parser'))
        posts.append(original_link(doc, slug, '#archive-browser'))
    for section_id in ('archive-browser', 'kline-zone', 'tg-zone', 'articles-zone', 'zhihu-notes-zone'):
        section = doc.find(id=section_id)
        if not section or section.has_attr('data-academy-posts'):
            continue
        for control in section.select('.archive-controls, .archive-status, .kline-controls, .articles-controls, input, select, button'):
            control.decompose()
        section.append(original_link(doc, slug, f'#{section_id}'))

    main = doc.select_one('.main-content, main.main, main.page-wrap')
    if not main:
        raise ValueError(f'Missing article content in {slug}')
    main.name = 'main'
    main['id'] = main.get('id', 'academy-content')
    doc.body['class'] = [*doc.body.get('class', []), 'books-shell', 'academy-reader-page']
    doc.title.string = f'{name} · 交易员研习 · Books'
    doc.head.insert(0, doc.new_tag('meta', attrs={'http-equiv': 'Content-Security-Policy', 'content': READER_CSP}))
    doc.head.append(BeautifulSoup(shared_head('../../', reader=True), 'html.parser'))
    toolbar = f'''{shell('../../')}<nav class="academy-reader-toolbar" aria-label="阅读导航"><a href="../index.html">‹ 交易员研习</a><span>{esc(name)}</span><button id="academy-toc-toggle" type="button" aria-controls="academy-toc-dialog" aria-expanded="false">章节目录</button></nav>'''
    doc.body.insert(0, BeautifulSoup(toolbar, 'html.parser'))
    doc.select_one('.skip')['href'] = '#' + main['id']
    if slug == 'laoemo':
        navigation = doc.select_one('nav.toolbar-panel')
        navigation['class'] += ['sidebar']
        for control in navigation.select('.mode-btn'):
            control.name = 'a'
            control['href'] = 'laoemo-contracts.pdf' if control.get('id') == 'btnPdfMode' else '#webReader'
        layout = doc.new_tag('div', attrs={'class': 'layout-container academy-book-layout'})
        main.wrap(layout)
        layout.insert(0, navigation.extract())
    source = doc.new_tag('p')
    link = doc.new_tag('a', href=f'https://github.com/{REPO}/tree/{revision}/{slug}', target='_blank', rel='noopener noreferrer')
    link.string = f'Trader-Archives · {revision[:12]}'
    source.append(link)
    main.append(source)
    doc.body.append(doc.new_tag('script', defer='', src=f'../reader-ui.js?v={READER_UI_VERSION}-sync-1'))
    if posts and posts.has_attr('data-academy-posts'):
        doc.body.append(doc.new_tag('script', defer='', src='../reader-sync.js?v=1'))
    return str(doc)


def write_page(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name('.' + path.name + '.new')
    temporary.write_bytes(data)
    temporary.replace(path)


def same_reader_data(current, previous):
    paths = {file.relative_to(current) for file in current.rglob('*.json') if file.is_file()}
    if paths != {file.relative_to(previous) for file in previous.rglob('*.json') if file.is_file()}:
        return False
    for path in paths:
        new, old = current / path, previous / path
        if not new.samefile(old) and not filecmp.cmp(new, old, shallow=False):
            return False
    return True


def build_pages(source, stage, active, people, revision, published_at):
    readers = {person['slug'] for person in people}
    active_manifest = active / 'import-manifest.json'
    previous = ({row['slug']: row['sourceSha256'] for row in json.loads(active_manifest.read_text())['readers']}
                if active_manifest.is_file() else {})
    manifest = dict(repository=REPO, commit=revision, publishedAt=published_at, readers=[])
    for person in people:
        slug = person['slug']
        file = source / slug / 'index.html'
        raw = file.read_bytes()
        digest = hashlib.sha256(raw).hexdigest()
        previous_page = active / slug / 'index.html'
        avatar = person['avatar']
        if not avatar.startswith('data:') and not (stage / avatar).is_file():
            raise ValueError(f'Missing reader avatar: {avatar}')
        # A legacy reader renders data through upstream JavaScript. A data-only
        # change also needs the safe renderer even when the raw page is identical.
        if previous.get(slug) == digest and previous_page.is_file() and same_reader_data(stage / slug, active / slug):
            page = previous_page.read_bytes()
        else:
            page = adapt_reader(raw.decode(), person, readers, revision, stage).encode()
        write_page(stage / slug / 'index.html', page)
        manifest['readers'].append(dict(slug=slug, sourceSha256=digest))
    doc = BeautifulSoup(hub(people), 'html.parser')
    counts = doc.select('.academy-summary dd')
    counts[0].string = str(sum(p['kind'] == 'trader' for p in people))
    counts[1].string = str(sum(p['kind'] == 'book' for p in people))
    doc.select_one('#academy-results').string = f'共 {len(people)} 个资料入口'
    provenance = doc.select_one('.academy-source p:last-child')
    provenance.clear()
    provenance.append('来源 ')
    link = doc.new_tag('a', href=f'https://github.com/{REPO}/tree/{revision}', target='_blank', rel='noopener')
    link.string = 'Trader-Archives'
    provenance.append(link)
    provenance.append(' · ')
    license_link = doc.new_tag('a', href='LICENSE')
    license_link.string = 'MIT 许可'
    provenance.append(license_link)
    time = doc.new_tag('time', datetime=published_at)
    timestamp = datetime.fromisoformat(published_at.replace('Z', '+00:00')).astimezone(timezone(timedelta(hours=8)))
    time.string = timestamp.strftime('%Y-%m-%d %H:%M 北京时间')
    provenance.append(f' · {revision[:12]} · 最近同步 ')
    provenance.append(time)
    write_page(stage / 'index.html', str(doc).encode())
    for filename, value in (('catalog.json', people), ('import-manifest.json', manifest)):
        write_page(stage / filename, (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode())
    return manifest
