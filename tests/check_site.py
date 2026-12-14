"""Security and house-style checks for the site. Run from the repo root: python3 tests/check_site.py
Add --history to also scan every past commit for leaked keys.
Add --fix after editing an inline <script> to refresh that page's CSP hashes."""
import base64, hashlib, re, subprocess, sys

PAGES = ['index.html', '404.html',
         'projects/ap-reporting-agent-flow/index.html',
         'projects/food-affordability/index.html']
SECRETS = {
    'AWS key': r'AKIA[0-9A-Z]{16}',
    'private key': r'-----BEGIN [A-Z ]*PRIVATE KEY-----',
    'GitHub token': r'gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{40,}',
    'OpenAI/Anthropic key': r'sk-(ant-)?[A-Za-z0-9_-]{32,}',
    'Google API key': r'AIza[0-9A-Za-z_-]{35}',
    'Slack token': r'xox[abprs]-[A-Za-z0-9-]{10,}',
    'hard-coded password': r'(?i)passw(or)?d\s*[:=]\s*["\'][^"\']{4,}["\']',
}
fails = []

def tracked():
    return subprocess.run(['git', 'ls-files'], capture_output=True, text=True).stdout.split()

for page in PAGES:
    html = open(page, encoding='utf-8').read()
    csp = re.search(r'http-equiv="Content-Security-Policy" content="([^"]+)"', html)
    if not csp:
        fails.append(f'{page}: no Content-Security-Policy meta tag')
        continue
    hashes = ["'sha256-%s'" % base64.b64encode(hashlib.sha256(body.encode()).digest()).decode()
              for attrs, body in re.findall(r'<script(?![^>]*\bsrc=)([^>]*)>(.*?)</script>', html, re.S)
              if 'ld+json' not in attrs]
    if '--fix' in sys.argv:
        policy = re.sub(r" 'sha256-[^']+'", '', csp.group(1)).replace(
            "script-src 'self'", ' '.join(["script-src 'self'"] + hashes) if hashes else "script-src 'self'", 1)
        html = html.replace(csp.group(1), policy)
        open(page, 'w', encoding='utf-8').write(html)
        csp = re.search(r'http-equiv="Content-Security-Policy" content="([^"]+)"', html)
    for h in hashes:
        if h not in csp.group(1):
            fails.append(f'{page}: an inline script changed, so its CSP hash is stale. Run with --fix')
    # Google rejects date-only values on ProfilePage dates: they need a time and timezone.
    for key, val in re.findall(r'"(date(?:Created|Modified|Published))":\s*"([^"]*)"', html):
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?([+-]\d{2}:\d{2}|Z)', val):
            fails.append(f'{page}: {key} "{val}" needs a time and timezone, like 2026-11-22T00:00:00+08:00')
    for tag in re.findall(r'<script[^>]*src="https?://[^>]*>', html):
        if 'integrity=' not in tag:
            fails.append(f'{page}: CDN script without integrity hash: {tag[:80]}')

# House style: the template patterns removed on 2026-12-01 stay out.
home = open('index.html', encoding='utf-8').read()
home = re.sub(r'<script.*?</script>', '', home[home.find('<body'):], flags=re.S)
for what, pat in {'a label above a heading': r'<p class="[^"]*(?:label|eyebrow)[^"]*">[^<]*</p>\s*<h[1-3]',
                  'an accent word in a heading': r'<h[1-3][^>]*>[^\n]*<em>',
                  'a middle dot': '·', 'a stat strip': 'hero-stats', 'a period in a title': r'<h[1-3][^>]*>[^<]*(?<!Co)\.</h',
                  'a placeholder instead of a label': r'placeholder=', 'filter badges': r'Jump to a kind'}.items():
    if re.search(pat, home):
        fails.append(f'index.html: {what} is back')
if home.count('30–40%') > 3:
    fails.append('index.html: 30–40% appears more than three times')
order = re.findall(r'<section class="(\w+)"', home)
if order[:2] != ['hero', 'work']:
    fails.append(f'index.html: the work no longer follows the hero ({order})')
css = open('css/style.css', encoding='utf-8').read()
for what, pat in {'the green run': r'#3ecf8e',
                  'a one-off corner radius': r'border-radius: (?!999px|50%|2px|32px|var\(|calc\()', 'negative kerning': r'letter-spacing: -',
                  # The divider-line ban is lifted: the user asked for the reference dashboard's boxes, with a hairline under the profile.
                  # A mask-image fade is allowed: the hero workflow fades the edge where the camera cuts a step off (no colour).
                  'a gradient': r'^(?!\s*mask-image:).*gradient\(', 'an untinted gray': r'#(?!ffffff)([0-9a-f]{2})\1\1\b'}.items():
    if re.search(pat, css, flags=re.M):
        fails.append(f'css/style.css: {what} is back')
# Frosted glass only on the contact form: the user asked for liquid glass there on 2026-12-14.
for selector in re.findall(r'([^{}]+)\{[^{}]*backdrop-filter', re.sub(r'/\*.*?\*/', '', css, flags=re.S)):
    if '#mailDialog' not in selector:
        fails.append(f'css/style.css: frosted glass is back outside the contact form ({selector.strip()})')
# Motion and touch, after Apple's guidance: hover styles only for a pointer that hovers, no slow or bouncing interface motion.
plain = re.sub(r'/\*.*?\*/', '', css, flags=re.S)
stack = []
for rule in re.finditer(r'([^{}]*)\{|\}', plain):
    if rule.group(0) == '}':
        stack.pop()
        continue
    head = rule.group(1).strip()
    if ':hover' in head and not any('hover: hover' in h for h in stack):
        fails.append(f'css/style.css: hover style would stick on touch: {head[:60]}')
    stack.append(head)
for line in re.findall(r'transition: [^;]+;', plain):
    if re.search(r'(?<![\d.])(\.3[1-9]|\.[4-9]\d?|[1-9][\d.]*)s', line):
        fails.append(f'css/style.css: interface motion over .3s: {line[:60]}')
if 'back.out' in open('js/motion.js').read():
    fails.append('js/motion.js: a bounce without a gesture is back')

for page, pat in {'projects/food-affordability/index.html': r'(?i)#faf9f5|#c2410c|Georgia|class="kicker"|class="no"|class="logo"',
                  'projects/ap-reporting-agent-flow/index.html': r'text-transform:uppercase|fonts\.googleapis|class="eyebrow|radial-gradient|class="crumbs|class="mark|placeholder='}.items():
    if re.search(pat, open(page, encoding='utf-8').read()):
        fails.append(f'{page}: an old template style is back')

for f in tracked():
    if not f.endswith(('.html', '.js', '.css', '.json', '.md', '.txt', '.xml', '.py', '.yml')):
        continue
    text = open(f, encoding='utf-8', errors='ignore').read()
    for name, pat in SECRETS.items():
        if re.search(pat, text):
            fails.append(f'{f}: looks like a {name}')
    if f.startswith('js/') and 'vendor' not in f and re.search(r'\bdebugger\b|console\.(log|debug)\(', text):
        fails.append(f'{f}: leftover debugging code')

if '--history' in sys.argv:
    log = subprocess.run(['git', 'log', '-p', '--all', '--no-color', '-U0'],
                         capture_output=True, text=True, errors='ignore').stdout
    for name, pat in SECRETS.items():
        if re.search(pat, log):
            fails.append(f'git history: a past commit contains something like a {name}')

print('\n'.join(fails) or 'All site checks passed.')
sys.exit(1 if fails else 0)
