"""Check showcase navigation and fully decode the optimized media with FFmpeg."""
import argparse
from collections import Counter
import json
from pathlib import Path
import re
import subprocess
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[2]
SHOWCASE = ROOT / 'docs/showcase'
MEDIA = SHOWCASE / 'media'
PAGES = [ROOT / 'README.md', ROOT / 'docs/portfolio/RESUME.md', SHOWCASE / 'README.md',
         SHOWCASE / 'engineering.md', SHOWCASE / 'reproduce.md']
PAGES += [ROOT / 'docs' / name / 'README.md' for name in
          ('api', 'architecture', 'database', 'deployment', 'testing', 'screenshots')]


def headings(path):
    text = re.sub(r'```.*?```', '', path.read_text(), flags=re.S)
    names = []
    for heading in re.findall(r'^#{1,6} +(.+)$', text, re.M):
        name = re.sub(r'[^\w\- ]', '', heading.lower()).replace(' ', '-')
        candidate = name
        counter = 0
        while candidate in names:
            counter += 1
            candidate = f'{name}-{counter}'
        names.append(candidate)
    return names


def check_pages():
    referenced = set()
    links = 0
    for page in PAGES:
        source = re.sub(r'```.*?```', '', page.read_text(), flags=re.S)
        for ref in re.findall(r'\]\(([^\s)]+)\)', source) + re.findall(r'(?:href|src|srcset)="([^"]+)"', source):
            parts = urlsplit(ref)
            if parts.scheme or parts.netloc:
                continue
            path = (page.parent / unquote(parts.path)).resolve() if parts.path else page
            assert path.is_relative_to(ROOT) and path.exists(), f'{page.name} has missing local target {ref}'
            if parts.fragment and path.suffix == '.md':
                assert unquote(parts.fragment) in headings(path), f'Missing section {ref} from {page}'
            if path.is_relative_to(MEDIA):
                referenced.add(path.name)
            links += 1
        for tag in re.findall(r'<img\b[^>]*>', source):
            assert re.search(r'\balt="[^"]+"', tag), f'HTML image without alternative text in {page}'
        for alt in re.findall(r'!\[([^]]*)\]\(', source):
            assert alt.strip(), f'Image without alternative text in {page}'
    return links, referenced


def inspect(path):
    result = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-show_streams', '-show_format',
                                               '-of', 'json', str(path)]))
    stream = next(s for s in result['streams'] if s['codec_type'] == 'video')
    assert stream['width'] > 0 and stream['height'] > 0, path
    duration = float(result['format'].get('duration', 0))
    if path.suffix == '.mp4':
        assert stream['codec_name'] == 'h264' and stream['pix_fmt'] == 'yuv420p' and duration > 2, path
    if path.name == 'campustrade.mp4':
        assert 60 <= duration <= 90 and any(s['codec_name'] == 'mov_text' for s in result['streams']), path
    if path.suffix == '.gif':
        assert 10 <= duration <= 20 and int(stream['nb_frames']) > 20, path
    subprocess.run(['ffmpeg', '-nostdin', '-v', 'error', '-xerror', '-i', str(path), '-map', '0:v:0', '-f', 'null', '-'], check=True)
    return duration


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--links-only', action='store_true', help='Skip media probing and decoding')
    args = parser.parse_args()
    links, referenced = check_pages()
    files = sorted(p for p in MEDIA.iterdir() if p.is_file())
    assert {p.name for p in files} == referenced, 'Unreferenced or missing showcase files'
    print(f'{links} relative links and their Markdown fragments resolve. {len(files)} referenced assets.')
    if args.links_only:
        return
    counts = Counter()
    for path in files:
        if path.suffix == '.vtt':
            assert path.read_text().startswith('WEBVTT\n') and len(re.findall('-->', path.read_text())) > 8
        else:
            assert path.suffix in {'.mp4', '.gif', '.webp'}, path
            duration = inspect(path)
            print(f'{path.name:24} {path.stat().st_size:9,} bytes' + (f'  {duration:.2f} s' if duration else ''))
        counts[path.suffix] += 1
    print('Verified media:', dict(counts))


if __name__ == '__main__':
    main()
