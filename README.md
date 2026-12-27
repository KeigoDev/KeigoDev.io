# Matthew Ferrer: portfolio resources

Complete portable website, exported September 24, 2026.
Daylight Studio LLC (Digital Architect Developer, independent contractor): September 2026–December 2026.
Citi experience: October 2025–October 2026.

## Folders

    index.html            the portfolio (home page)
    404.html              shown by GitHub Pages for a missing address (absolute links)
    tests/                security and page checks (see Checks below)
    robots.txt            search engine files; they stay at the top level
    sitemap.xml
    css/style.css         design tokens, responsive layout and states
    js/script.js          dashboard views and navigation, project cards and pop-ups, website tabs, employer logos, photo viewer, contact
    js/motion.js          the hero and How I work workflows, website tour and tab changes
    js/vendor/            GSAP, ScrollTrigger and Lenis
    projects/             one folder per interactive project, each with its own address
      ap-reporting-agent-flow/   the AI agent workflow builder and its n8n workflow file
      food-affordability/        backup copy of the Food Affordability PH dashboard (live copy is in its own repo)
    assets/brand/         logo, favicon, home-screen icon, link preview image
    assets/fonts/         web fonts
    assets/logos/         certificate, employer and tool logos (sources in SOURCES.md)
    assets/web/           compressed photos the page uses
    assets/work/          project and website screenshots, and the British Airways dashboard recording
    assets/downloads/     Power BI files, Excel and CSV datasets offered as downloads
    assets/originals/     full-size photos the compressed ones were made from (not loaded by the page)

assets/ap-reporting-agent-flow.html and assets/food-affordability-dashboard.html are only redirects, so
links to the old addresses keep working.

## Open locally

Extract the entire ZIP first. Open index.html in a modern browser.
Keep every folder beside index.html.
For a local web preview, if Python 3 is installed, open a terminal inside this
folder and run:

    python3 -m http.server 8000

Then visit http://localhost:8000. Press Ctrl+C to stop the server.
Clipboard permissions vary by browser; the email-copy button provides a manual
copy fallback. The message pop-up sends through Web3Forms (web3forms.com) to the inbox;
its access key is WEB3FORMS_KEY at the top of the contact section in js/script.js.

## Publish elsewhere

This is a static website with no package installation or build step.
Upload index.html, 404.html, robots.txt, sitemap.xml and the css/, js/, projects/ and assets/
folders to your static host's public directory. Preserve filename capitalization
and relative paths. Do not upload only index.html.

This export does not contain hosting credentials or account-specific configuration.
This README is handoff documentation and does not
need to be published. Working notes (docs/, .impeccable/) stay local and are not committed.

## Editing

Edit career dates, project descriptions, and destination links in index.html.
Edit colors, typography, responsive layouts, and motion in css/style.css.
Colors and type sizes are tokens at the top of css/style.css (--bg, --ink, --accent, --step-*).
Design: light and information-first. The work follows the hero, and the main project is the largest thing in it.
Headings stand alone, groups are made with space instead of lines or boxes, and nothing moves unless it answers the visitor or
can be paused. Corners come in three kinds: 8px controls, 16px surfaces, round pills; an inner corner is the outer one minus the padding.
Unique to this site: the live dashboard recording in the project cards, the browser tour of the client
websites, his own photographs, and the hero workflow.
Palette: one pink for what can be acted on (#ffbcca buttons with dark pink text, #cb1861 for links on hover) over grays tinted
blue: #fafbfd ground, #f0f2f7 fields, a #14171f panel for the contact.
Typefaces: Satoshi for everything (ITF Free Font License); IBM Plex Mono (SIL Open Font License) only for real code:
the terminal replay. All stored in assets/fonts/, so they work offline too. The Satoshi files are trimmed
to Latin letters, punctuation and arrows to load faster; the stylesheet also sets size-matched stand-ins
(Arial) so text does not move when the web fonts arrive.
Edit interface behavior in js/script.js.
Animations live in js/motion.js (GSAP, ScrollTrigger and Lenis, stored in js/vendor/).
If those files are missing, or a visitor has reduced motion turned on, the page still works without animation.
The mark is my Notion avatar with no background (assets/brand/face.png): beside my name in the nav, alone once the page scrolls, and the browser tab icon (assets/brand/favicon.png); the link preview image is assets/brand/og-image.jpg, rebuilt from the hero with `node scripts/og-image.mjs` after any visual change.

Power BI files are downloads, not embedded browser dashboards. They require
compatible Power BI software to inspect. The WHO CSV stays in assets/downloads/ but is not linked from the page;
the WHO card links to the WHO data source instead.

## Checks

Every page carries a Content Security Policy (the meta tag after charset). It lists the only places
scripts may come from, plus a fingerprint of each inline <script>. Edit an inline script and the
browser blocks it until the fingerprint is refreshed, so run these before each push:

    python3 tests/check_site.py           # CSP fingerprints, CDN integrity, leaked keys, debug code, house style
    python3 tests/check_site.py --fix     # refresh fingerprints after editing an inline script
    python3 tests/check_site.py --history # also scan every past commit for keys

    python3 -m http.server 8765 &
    node tests/browser.mjs                # every page loads with nothing blocked; form sends;
                                          # the AP builder runs a booby-trapped workflow safely

browser.mjs needs Playwright (npm i -g playwright, then set PLAYWRIGHT to its index.mjs path).
