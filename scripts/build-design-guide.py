#!/usr/bin/env python3
"""Render the private design guide, without adding it to the public app build.

Dependency: python3 -m pip install --target .local/design-tools markdown
Usage: python3 scripts/build-design-guide.py [--output DIRECTORY]
"""
from pathlib import Path
import argparse
import re
import shutil
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / '.local/design-tools'))
try:
    import markdown
except ImportError:
    sys.exit('Install renderer: python3 -m pip install --target .local/design-tools markdown')
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--output', type=Path, default=ROOT / '.local/design-guide')
args = parser.parse_args()
out = args.output.resolve()
out.mkdir(parents=True, exist_ok=True)
(out / 'assets').mkdir(exist_ok=True)
source = (ROOT / 'docs/design-choices.md').read_text()
# Resolve documentation links to the separately rendered technical reference.
source = source.replace('(design-system.md)', '(technical.html)')
body = markdown.markdown(source, extensions=['tables', 'fenced_code', 'toc'])
template = (ROOT / 'docs/design-guide/template.html').read_text()
(out / 'index.html').write_text(template.replace('<!-- ARTICLE -->', body))
technical_source = (ROOT / 'docs/design-system.md').read_text().replace('(design-choices.md)', '(index.html)')
# Bundle only explicitly referenced source files; do not expose the repository.
for relative in set(re.findall(r'\]\(\.\./([^)]*)\)', technical_source)):
    path = ROOT / relative
    if path.is_file():
        destination = out / 'source' / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, destination)
technical_source = technical_source.replace('](../', '](source/').replace('(source/web/assets/)', '(assets/Lora-OFL.txt)').replace('(development.md)', '(development.html)')
shutil.copy2(ROOT / 'web/assets/Lora-OFL.txt', out / 'assets/Lora-OFL.txt')
technical = markdown.markdown(technical_source, extensions=['tables', 'fenced_code'])
(out / 'technical.html').write_text(template.replace('<!-- ARTICLE -->', technical).replace('Snip design choices', 'Snip technical reference'))
development = markdown.markdown((ROOT / 'docs/development.md').read_text(), extensions=['tables', 'fenced_code'])
(out / 'development.html').write_text(template.replace('<!-- ARTICLE -->', development))
for name in ['style.css', 'examples.mjs']:
    shutil.copy2(ROOT / 'docs/design-guide' / name, out / name)
shutil.copytree(ROOT / 'docs/assets/design', out / 'assets/design', dirs_exist_ok=True)
shutil.copy2(ROOT / 'web/assets/lora-semibold.woff2', out / 'assets/lora-semibold.woff2')
(out / 'palettes.json').write_text((ROOT / 'web/theme-palettes.json').read_text())
print(out)
