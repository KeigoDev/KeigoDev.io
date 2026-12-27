// Loads every page in a headless browser and fails on blocked resources, script errors,
// or HTML injection through an imported workflow.
// Run from the repo root: python3 -m http.server 8765 & node tests/browser.mjs
// Needs Playwright; set PLAYWRIGHT to its index.mjs path if it is installed globally.
import { readFile } from 'node:fs/promises';
const { chromium, webkit, devices } = await import(process.env.PLAYWRIGHT || 'playwright');
const BASE = process.env.BASE || 'http://localhost:8765';
const fails = [];
const browser = await chromium.launch();

async function open(path) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => /Content Security Policy|Refused to/.test(m.text()) && errors.push(m.text()));
  await page.goto(BASE + path, { waitUntil: 'load' });
  await page.waitForTimeout(1200);
  return { page, check: label => errors.forEach(e => fails.push(`${label}: ${e.slice(0, 160)}`)) };
}

// Home page: the motion scripts load and the contact form reaches Web3Forms.
{
  const { page, check } = await open('/');
  if (!(await page.evaluate(() => !!window.gsap))) fails.push('home: motion scripts did not load');
  // The workflow canvas lives at the top of the Work view.
  await page.$eval('a[href="#work"]', a => a.click());
  await page.waitForTimeout(600);
  // The hero canvas draws every node (2 triggers, 5 steps, 4 agent tools, the end), a wire between each step,
  // the prompt with its request, and every tool logo resolves.
  const flow = await page.evaluate(() => {
    const hero = '.flow-view[data-flow="hero"]';
    return {
      nodes: document.querySelectorAll(hero + ' .flow-node').length,
      wires: document.querySelectorAll(hero + ' .flow-wire').length,
      tools: document.querySelectorAll(hero + ' .flow-tool-wire').length,
      prompt: !!document.querySelector(hero + ' .flow-prompt .flow-typed'),
      logos: [...document.querySelectorAll(hero + ' .flow-node img')].filter(img => !img.complete || !img.naturalWidth).map(img => img.getAttribute('src'))
    };
  });
  if (flow.nodes !== 12 || flow.wires !== 7 || flow.tools !== 4 || !flow.prompt) fails.push(`home: hero canvas drew ${JSON.stringify(flow)}`);
  if (flow.logos.length) fails.push(`home: hero canvas logos missing: ${flow.logos.join(', ')}`);
  // Every canvas draws (hero, How I work), and each expand button opens its region.
  const canvases = await page.$$eval('.flow-view', views => views.map(v => `${v.dataset.flow}:${v.querySelectorAll('.flow-node').length}`));
  if (canvases.join() !== 'hero:12,method:7') fails.push(`home: canvases drew ${canvases.join()}`);
  const expands = await page.$$eval('.expand:not(.step-toggle)', buttons => buttons.map(b => {
    b.click();
    const open = b.getAttribute('aria-expanded') === 'true' && document.getElementById(b.getAttribute('aria-controls')).classList.contains('is-open');
    b.click();
    return open;
  }));
  if (!expands.length || expands.includes(false)) fails.push('home: an expand button did not open its region');
  // The hero's + reveals two more chapters (12 + 5 + 5 nodes, the + included), then leaves.
  const reveal = await page.evaluate(() => {
    const more = () => document.querySelector('.flow-more');
    more().click();
    more().click();
    const end = document.querySelector('.flow-view[data-flow="hero"] .is-end');
    return { nodes: document.querySelectorAll('.flow-view[data-flow="hero"] .flow-node').length, gone: end.hidden, note: document.querySelector('.flow-live').textContent };
  });
  if (reveal.nodes !== 22 || !reveal.gone || !reveal.note.includes('Supplier risk view')) fails.push(`home: hero + did not reveal its chapters ${JSON.stringify(reveal)}`);
  // Back to the overview for its own checks.
  await page.$eval('a[href="#top"]', a => a.click());
  await page.waitForTimeout(600);
  // The overview's Credentials box shows the five issuers' logos and opens the certificates.
  const certs = await page.$eval('.peek-certs', tile => ({
    target: !!document.querySelector(tile.getAttribute('href')), logos: tile.querySelectorAll('.badge-stack img').length
  }));
  if (!certs.target || certs.logos !== 5) fails.push(`home: credentials box ${JSON.stringify(certs)}`);
  // Overview, as a dashboard: no hero buttons, six boxes with icons and showcases, and the one picture strip is
  // the tools: the Tools view's own tools, logo and name, drifting slowly and stopping while hovered. No pause button.
  const overview = await page.evaluate(() => ({
    actions: !!document.querySelector('.hero-actions'),
    // After the reference: six boxes, each with its icon tile and a showcase of what it opens.
    shows: document.querySelectorAll('.bento > .peek > .peek-show, .bento > .peek > .service-list, .bento > .peek > .peek-text + .peek-show').length,
    icons: document.querySelectorAll('.bento > .peek .peek-icon svg').length,
    nlp: !!document.querySelector('.service-list a[href="#p-ngram"]') && /N-gram language model/.test(document.querySelector('.show-chips')?.textContent),
    pause: !!document.querySelector('#toolPause, .tool-strip button'),
    strip: [...document.querySelectorAll('#toolStrip ul:not([aria-hidden]) .tile')].map(t => [t.querySelector('img') ? 1 : 0, t.textContent.trim()]),
    tools: [...document.querySelectorAll('#toolGroups .tile')].map(t => t.textContent.trim()),
    copy: document.querySelector('#toolStrip ul[aria-hidden="true"]')?.children.length
  }));
  const stripX = () => page.$eval('.tool-track', t => new DOMMatrix(getComputedStyle(t).transform).m41);
  const x0 = await stripX();
  await page.waitForTimeout(600);
  const x1 = await stripX();
  await page.hover('.tool-run');
  await page.waitForTimeout(100);
  const x2 = await stripX();
  await page.waitForTimeout(500);
  const x3 = await stripX();
  await page.mouse.move(0, 0);
  if (overview.actions || overview.shows < 6 || overview.icons !== 6 || !overview.nlp || overview.pause || overview.strip.length !== overview.tools.length || overview.copy !== overview.tools.length
    || overview.strip.some(([logo, name], i) => name !== overview.tools[i] || (!logo && !/GEP|Zephyr/.test(name))) || !(x1 < x0) || x3 !== x2) {
    fails.push(`home: overview ${JSON.stringify({ ...overview, strip: overview.strip.length, tools: overview.tools.length, moved: x0 - x1, hovered: x2 - x3 })}`);
  }
  // The whole How I work canvas is visible at every step, and runs in the site's pink.
  const method = await page.$$eval('.flow-view[data-flow="method"] .flow-node', nodes => nodes.map(n => Number(getComputedStyle(n).opacity)));
  if (Math.min(...method) < 0.35) fails.push('home: How I work hides part of its workflow');
  const run = await page.$eval('.flow-view[data-flow="method"]', v => getComputedStyle(v).getPropertyValue('--pink').trim());
  if (run !== '#ff91ac') fails.push(`home: How I work runs in ${run}`);
  // All 27 tools, GoHighLevel included, are listed in the Tools view without opening anything.
  await page.$eval('a[href="#skills"]', a => a.click());
  const tools = await page.$$eval('#toolGroups .tile', t => t.filter(x => x.checkVisibility()).length);
  await page.$eval('a[href="#top"]', a => a.click());
  const ghl = await page.$eval('#toolGroups', g => [...g.querySelectorAll('.tile')].some(t => t.textContent.includes('GoHighLevel') && t.querySelector('img[src$="ghl.svg"]')));
  if (tools !== 27 || !ghl) fails.push(`home: ${tools} of 27 tools on show, GoHighLevel ${ghl ? 'shown' : 'missing'}`);
  // Work: the workflow canvas sits above the projects, all twelve as same-sized cards in one scrolling row,
  // and no drop-down is left in the menu.
  await page.$eval('a[href="#work"]', a => a.click());
  await page.waitForTimeout(400);
  const cards = await page.evaluate(() => {
    const list = [...document.querySelectorAll('#work .slider > .project')];
    const flow = document.querySelector('#work .flow-view[data-flow="hero"]');
    return {
      count: list.length,
      flowFirst: !!flow && flow.checkVisibility() && flow.getBoundingClientRect().top < document.querySelector('#work .slider').getBoundingClientRect().top,
      widths: new Set(list.map(c => Math.round(c.getBoundingClientRect().width))).size,
      buttons: list.filter(c => c.querySelector('.project-open')).length,
      dropdown: !!document.querySelector('#workToggle, #workPanel, .work-tile, .nav-caret, .deck')
    };
  });
  if (cards.count !== 12 || !cards.flowFirst || cards.widths !== 1 || cards.buttons !== 12 || cards.dropdown) fails.push(`home: work cards ${JSON.stringify(cards)}`);
  // Filters by type: each shows only its tagged cards with the right count, and All brings back the 12.
  const filters = await page.$$eval('.filter-btn', buttons => buttons.map(b => {
    b.click();
    const shown = [...document.querySelectorAll('.slider .project')].filter(c => c.checkVisibility());
    const tags = b.dataset.filter.split(' ').filter(Boolean);
    const right = shown.every(c => !tags.length || tags.some(t => c.dataset.tags.split(' ').includes(t)));
    return [b.textContent.trim().split(' ')[0], shown.length, +b.querySelector('.filter-count').textContent, right, b.getAttribute('aria-pressed')];
  }));
  await page.click('.filter-btn[data-filter=""]');
  const afterAll = await page.$$eval('.slider .project', cs => cs.filter(c => c.checkVisibility()).length);
  if (filters.length < 4 || filters.some(([, shown, count, right, pressed]) => !shown || shown !== count || !right || pressed !== 'true') || filters[0][1] !== 12 || afterAll !== 12) {
    fails.push(`home: project filters ${JSON.stringify({ filters, afterAll })}`);
  }
  // Under All the cards glide without stopping (moving in each of two back-to-back seconds, so not in 4 s steps),
  // with no scrollbar; a single filter makes them a row you scroll, back in the original order.
  await page.mouse.move(0, 0);
  const cardOrder = () => page.$$eval('.slider .project', cs => cs.map(c => c.id).join());
  const original = await cardOrder();
  const carouselOf = () => page.$eval('.slider', s => [s.classList.contains('is-carousel'), getComputedStyle(s).overflowX, Math.round(document.querySelector('#p-converter').getBoundingClientRect().left)]);
  const [onAll, hiddenAll, c0] = await carouselOf();
  await page.waitForTimeout(1000);
  const [, , c1] = await carouselOf();
  await page.waitForTimeout(1000);
  const [, , c2] = await carouselOf();
  await page.click('.filter-btn[data-filter="python"]');
  const [onPython, overflowPython] = await carouselOf();
  await page.click('.filter-btn[data-filter=""]');
  const order = await cardOrder();
  if (!onAll || hiddenAll !== 'hidden' || !(c1 < c0 - 10) || !(c2 < c1 - 10) || onPython || overflowPython !== 'auto' || order !== original) {
    fails.push(`home: project carousel ${JSON.stringify({ onAll, hiddenAll, c0, c1, c2, onPython, overflowPython, sameOrder: order === original })}`);
  }
  await page.$eval('a[href="#top"]', a => a.click());
  // The contact sheet is liquid glass: it blurs the page behind through a translucent white, and turns solid
  // for someone who asked their system for more contrast.
  const glassOf = () => page.evaluate(async () => {
    const d = document.querySelector('#mailDialog');
    d.showModal();
    await new Promise(done => setTimeout(done, 450)); // past the materialize transition
    const s = getComputedStyle(d);
    const out = { blur: s.backdropFilter || s.webkitBackdropFilter, alpha: +(s.backgroundColor.match(/[\d.]+(?=\))/)?.[0] ?? 1), rgba: s.backgroundColor.startsWith('rgba') };
    d.close();
    return out;
  });
  const glass = await glassOf();
  if (!/blur\([1-9]\d*px\)/.test(glass.blur) || !glass.rgba || !(glass.alpha < 1)) fails.push(`home: contact sheet is not glass ${JSON.stringify(glass)}`);
  await page.emulateMedia({ contrast: 'more' });
  const solid = await glassOf();
  await page.emulateMedia({ contrast: null });
  if (solid.rgba || /blur/.test(solid.blur)) fails.push(`home: contact sheet stays glass with more contrast ${JSON.stringify(solid)}`);
  // Landing on a section marks its heading, also with reduced motion.
  const cue = await page.evaluate(() => { window.arrive(document.querySelector('#skills')); return document.querySelector('#skills .title').classList.contains('is-arriving'); });
  if (!cue) fails.push('home: arrival cue did not mark the heading');
  // Nothing runs off the side, on a phone or a desktop.
  for (const width of [390, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) fails.push(`home: page is wider than a ${width}px screen`);
  }
  // One typeface: Satoshi everywhere, the code font only in the terminal replay,
  // and no section label or headline word in pink (pink is for what can be acted on).
  const type = await page.evaluate(() => {
    const els = [...document.querySelectorAll('body *')].filter(el => [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()));
    const family = el => getComputedStyle(el).fontFamily.split(',')[0].replace(/["']/g, '').trim();
    return {
      mono: els.filter(el => family(el) === 'IBM Plex Mono' && !el.closest('.cover-term')).slice(0, 3).map(el => el.textContent.trim().slice(0, 30)),
      other: [...new Set(els.map(family))].filter(f => !['Satoshi', 'IBM Plex Mono'].includes(f)),
      pink: [...document.querySelectorAll('.label, .title, .hero-title')].filter(el => getComputedStyle(el).color === 'rgb(203, 24, 97)').map(el => el.textContent.trim().slice(0, 30))
    };
  });
  if (type.mono.length || type.other.length || type.pink.length) fails.push(`home: type ${JSON.stringify(type)}`);
  // Dashboard: one view at a time. Each link shows its view's sections and marks its nav item; a link
  // into another view lands on its target; Back returns to the view before.
  const go = hash => page.$eval(`a[href="${hash}"]`, a => a.click());
  const shownNow = () => page.$$eval('main > section', s => s.filter(x => !x.hidden).map(x => x.id).join());
  const views = { top: 'top', 'about-me': 'about-me,credentials', about: 'about', work: 'work,clients', experience: 'experience', skills: 'skills', faq: 'faq,contact' };
  const wrongViews = [];
  for (const [id, want] of Object.entries(views)) {
    await go(`#${id}`);
    await page.waitForTimeout(300);
    const marked = await page.evaluate(id => document.querySelector(`.nav-links > a[href="#${id}"]`).getAttribute('aria-current') === 'page', id);
    const got = await shownNow();
    if (got !== want || !marked) wrongViews.push(`${id}:${got}:${marked}`);
  }
  // Any in-page link deep into another view (here the websites, inside Work) opens that view at its target.
  await page.evaluate(() => { const a = Object.assign(document.createElement('a'), { href: '#clients' }); document.body.append(a); a.click(); a.remove(); });
  await page.waitForTimeout(1800);
  const landed = await page.$eval('#clients', el => Math.round(el.getBoundingClientRect().top));
  const viewAfterJump = await shownNow();
  await page.goBack();
  await page.waitForTimeout(400);
  const viewAfterBack = await shownNow();
  if (wrongViews.length || viewAfterJump !== views.work || landed < 0 || landed > 200 || viewAfterBack !== views.faq) {
    fails.push(`home: dashboard ${JSON.stringify({ wrongViews, viewAfterJump, landed, viewAfterBack })}`);
  }
  await go('#top');
  // Profile: a verified badge beside the name, then one row of four buttons with their logos. WhatsApp pops up the
  // number with a chat link, Discord pops up the username and copies it, GitHub and LinkedIn go straight to the
  // profiles, and Esc closes a pop-up back onto its button. The summary lives in About, not the first screen.
  // The page ends with its last view: no footer.
  const profile = await page.evaluate(() => {
    const box = document.querySelector('.side-profile');
    const items = [...box.querySelectorAll('.side-links li > *')];
    return {
      badge: !!box.querySelector('.side-name .verified[aria-label="Verified"]'),
      names: items.map(el => el.textContent.trim()).join(),
      logos: items.filter(el => el.querySelector('img')).length,
      tops: new Set(items.map(el => Math.round(el.getBoundingClientRect().top))).size,
      links: [...box.querySelectorAll('.side-links a')].map(a => [a.href, a.target].join(' ')),
      oldLines: !!document.querySelector('.side-role, .side-status, .hero-sub, .discord-copy'),
      footer: !!document.querySelector('footer, .site-footer')
    };
  });
  const wantLinks = ['https://github.com/KeigoDev _blank', 'https://www.linkedin.com/in/matthew-ferrer-profile/ _blank'];
  if (!profile.badge || profile.oldLines || profile.footer || profile.names !== 'WhatsApp,GitHub,LinkedIn,Discord' || profile.logos !== 4
    || profile.tops !== 1 || JSON.stringify(profile.links) !== JSON.stringify(wantLinks)) fails.push(`home: profile ${JSON.stringify(profile)}`);
  const popup = async (name, copy) => {
    await page.click(`.side-profile [data-dialog="${name}"]`);
    await page.waitForTimeout(300);
    const seen = await page.evaluate(async ({ name, copy }) => {
      let got = '';
      navigator.clipboard.writeText = async text => { got = text; };
      const dialog = document.getElementById(name);
      const open = dialog.open && dialog.contains(document.activeElement);
      if (copy) {
        dialog.querySelector('.app-copy').click();
        await new Promise(r => setTimeout(r, 50));
      }
      return { open, text: dialog.textContent, chat: !!dialog.querySelector('a[href="https://wa.me/639452374753"][target="_blank"]'), got };
    }, { name, copy });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const after = await page.evaluate(name => ({ closed: !document.getElementById(name).open, back: document.activeElement.dataset.dialog === name }), name);
    return { ...seen, ...after };
  };
  const wa = await popup('waDialog', false);
  if (!wa.open || !wa.text.includes('+63 945 237 4753') || !wa.chat || !wa.closed || !wa.back) fails.push(`home: WhatsApp pop-up ${JSON.stringify({ ...wa, text: undefined })}`);
  const dc = await popup('discordDialog', true);
  if (!dc.open || !dc.text.includes('keigo.kei') || dc.got !== 'keigo.kei' || !dc.closed || !dc.back) fails.push(`home: Discord pop-up ${JSON.stringify({ ...dc, text: undefined })}`);
  const summary = await page.evaluate(() => document.querySelector('#about-me .intro')?.textContent.startsWith('I build the pipelines') && !document.querySelector('#top').textContent.includes('I build the pipelines'));
  if (!summary) fails.push('home: the summary is not in About, or still on the first screen');
  // About: the role, the education and the five certificates; Tools no longer shows the certificates.
  await go('#about-me');
  await page.waitForTimeout(300);
  // Each certificate shows its issuer's logo, loaded and the same tile size.
  await page.waitForFunction(() => [...document.querySelectorAll('.cert-logo img')].every(i => i.complete && i.naturalWidth), null, { timeout: 5000 }).catch(() => {});
  const certLogos = await page.$$eval('.cert', cs => cs.filter(c => {
    const tile = c.querySelector('.cert-logo'), img = tile?.querySelector('img');
    return img?.naturalWidth && tile.getBoundingClientRect().width === 48 && img.getBoundingClientRect().width > 12;
  }).length);
  if (certLogos !== 5) fails.push(`home: ${certLogos} of 5 certificates show their logo`);
  const about = await page.evaluate(() => ({
    role: document.querySelector('#about-me .bio-role')?.checkVisibility() && document.querySelector('#about-me .bio-role').textContent,
    education: document.querySelector('.education')?.checkVisibility() && document.querySelector('.edu-title').textContent,
    certs: [...document.querySelectorAll('.cert')].filter(c => c.checkVisibility()).length
  }));
  // How I got here: shown under the summary, dated steps in order, from the BS IT and the capstone to the current role.
  const journey = await page.evaluate(() => {
    const list = document.querySelector('#about-me .journey');
    const steps = [...document.querySelectorAll('#about-me .journey-step')];
    const dates = steps.map(s => s.querySelector('time')?.getAttribute('datetime')).filter(Boolean);
    return {
      shown: !!list?.checkVisibility(),
      below: !!list && document.querySelector('#about-me .intro').compareDocumentPosition(list) === Node.DOCUMENT_POSITION_FOLLOWING,
      ordered: dates.length >= 5 && dates.every((d, i) => i === 0 || d >= dates[i - 1]),
      start: steps[0]?.textContent.includes('BS in Information Technology') && steps.some(s => s.textContent.includes('capstone') && s.querySelector('a[href="#p-capstone"]')),
      now: steps.at(-1)?.textContent.includes('Analyst and AI context engineer')
    };
  });
  if (Object.values(journey).some(v => !v)) fails.push(`home: How I got here ${JSON.stringify(journey)}`);
  await go('#skills');
  await page.waitForTimeout(300);
  const certsInTools = await page.$$eval('.cert', cs => cs.filter(c => c.checkVisibility()).length);
  if (about.role !== 'Full-stack data analyst and AI context engineer' || about.education !== 'BS Information Technology' || about.certs !== 5 || certsInTools) {
    fails.push(`home: About view ${JSON.stringify({ ...about, certsInTools })}`);
  }
  await go('#top');
  // Overview: five linked boxes (Services is a box of links), each opening the view that shows its target.
  const peeks = await page.$$eval('a.peek', ps => ps.map(p => p.getAttribute('href')));
  const deadPeeks = [];
  for (const href of peeks) {
    await page.$eval(`.peek[href="${href}"]`, a => a.click());
    await page.waitForTimeout(300);
    if (!(await page.$eval(href, el => el.checkVisibility()))) deadPeeks.push(href);
    await go('#top');
  }
  if (peeks.length !== 5 || deadPeeks.length) fails.push(`home: overview tiles ${JSON.stringify({ peeks, deadPeeks })}`);
  // Services: numbered rows, each with the real logo of what it runs on, each opening the view its work is in.
  const services = await page.$$eval('.bento .services .service-list a', as => as.map(a => [a.textContent.trim(), a.getAttribute('href'), !!a.querySelector('img')?.getAttribute('src').startsWith('assets/logos/')]));
  const deadServices = [];
  for (const [name, href] of services) {
    await page.$eval(`.services a[href="${href}"]`, a => a.click());
    await page.waitForTimeout(300);
    if (!(await page.$eval(href, el => el.checkVisibility()))) deadServices.push(name);
    await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach(d => d.close()));
    await go('#top');
  }
  const names = services.map(s => s[0]).join('|');
  if (services.length < 6 || !/Websites/.test(names) || !/AI automation/.test(names) || !/GHL/.test(names) || services.some(s => !s[2]) || deadServices.length) {
    fails.push(`home: services ${JSON.stringify({ services, deadServices })}`);
  }
  // Project pop-ups: each card opens the pop-up with its own title, picture and full write-up; Esc closes it,
  // the card goes back in its place and focus returns to it. A link to a project opens its pop-up.
  // At 1440x900 every pop-up fits on screen with no scroll, the picture on the left of the words.
  await page.setViewportSize({ width: 1440, height: 900 });
  await go('#work');
  await page.waitForTimeout(300);
  const ids = await page.$$eval('#work .slider > .project', list => list.map(c => c.id));
  const badPopups = [];
  for (const id of ids) {
    await page.$eval(`#${id} .project-open`, b => b.click());
    await page.waitForTimeout(350);
    const seen = await page.evaluate(id => {
      const d = document.querySelector('#projectDialog');
      const media = d.querySelector('.project-media img, .project-media video, .project-media svg, .cover-term');
      return d.open && d.querySelector(`#${id} h3`)?.textContent === d.getAttribute('aria-label')
        && !!media && media.checkVisibility() && d.querySelector('.project-desc').checkVisibility() && d.querySelector('.project-more').checkVisibility()
        && location.hash === `#${id}`
        && [d, d.querySelector('.project-media'), d.querySelector('.card-body')].every(el => el.scrollHeight <= el.clientHeight + 1)
        && d.querySelector('.project-media').getBoundingClientRect().right <= d.querySelector('.card-body').getBoundingClientRect().left + 1
        && d.getBoundingClientRect().bottom <= innerHeight;
    }, id);
    // A thumbnail swaps into the main picture instead of opening another pop-up.
    const swapped = id !== 'p-capstone' || await page.evaluate(() => {
      const main = document.querySelector('#projectDialog .project-media > img');
      const before = main.getAttribute('src');
      document.querySelector('#projectDialog .photo-open').click();
      return main.getAttribute('src') !== before && !document.querySelector('.lightbox').open;
    });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(450);
    const back = await page.evaluate(id => !document.querySelector('#projectDialog').open && document.querySelector(`#work .slider > #${id}`)
      && document.activeElement === document.querySelector(`#${id} .project-open`) && location.hash === '#work', id);
    if (!seen || !back || !swapped) badPopups.push(`${id}:${seen}:${back}:${swapped}`);
  }
  await go('#top');
  await page.waitForTimeout(300);
  await page.evaluate(() => { const a = Object.assign(document.createElement('a'), { href: '#p-agentflow' }); document.body.append(a); a.click(); a.remove(); });
  await page.waitForTimeout(400);
  const deep = await page.evaluate(() => ({ view: !document.querySelector('#work').hidden, open: document.querySelector('#projectDialog').open, title: document.querySelector('#projectDialog h3')?.textContent }));
  await page.mouse.click(5, 5);
  await page.waitForTimeout(450);
  const backdropClosed = await page.$eval('#projectDialog', d => !d.open);
  if (ids.length !== 12 || badPopups.length || !deep.view || !deep.open || deep.title !== 'AP Reporting Agent Flow' || !backdropClosed) {
    fails.push(`home: project pop-ups ${JSON.stringify({ count: ids.length, badPopups, deep, backdropClosed })}`);
  }
  await go('#about');
  await page.click('.step-toggle[aria-controls="step-3"]');
  if (await page.$eval('#step-3', r => !r.classList.contains('is-open'))) fails.push('home: How I work step did not open');
  // Dropdowns animate their height where the browser supports it.
  const smooth = await page.$eval('.faq-list details', d => getComputedStyle(d, '::details-content').transitionProperty);
  if (!smooth.includes('block-size')) fails.push(`home: dropdowns do not animate height (${smooth})`);
  // FAQ: the questions recruiters and clients ask, and every link in an answer opens a view where its target shows.
  const faqWant = ['What services do you offer?', 'Do you take freelance or contract work?', 'Can you work remotely?', 'What did you study?', 'Can I verify your certificates?', 'What is the fastest way to reach you?'];
  const faqHave = await page.$$eval('.faq-list summary', s => s.map(x => x.textContent.trim()));
  const faqMissing = faqWant.filter(q => !faqHave.includes(q));
  const faqLinks = await page.$$eval('.faq-list a[href^="#"]', a => [...new Set(a.map(x => x.getAttribute('href')))]);
  const faqDead = [];
  for (const href of faqLinks) {
    await go('#faq');
    await page.$eval(`.faq-list a[href="${href}"]`, a => a.click());
    await page.waitForTimeout(600);
    if (!(await page.$eval(href, el => el.checkVisibility()))) faqDead.push(href);
    await page.keyboard.press('Escape');
  }
  await go('#top');
  if (faqHave.length < 8 || faqMissing.length || faqDead.length) fails.push(`home: FAQ ${JSON.stringify({ count: faqHave.length, faqMissing, faqDead })}`);
  // Website tabs slide from the side you move toward: back to the first tab wipes in from the left.
  await go('#clients');
  await page.locator('#clients').scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);
  const tabs = await page.$$('.site-tab');
  await tabs[1].click();
  await page.waitForTimeout(100);
  await tabs[0].click();
  const wipe = await page.$eval('.site-shot.is-on', s => s.style.clipPath);
  if (!/^inset\(0% [\d.]+% 0% 0%\)$/.test(wipe)) fails.push(`home: earlier site tab did not slide from the left (${wipe})`);
  // No play or pause buttons anywhere: the workflow, the site tour and the video stop off screen and under reduced motion.
  const playPause = await page.$$eval('button', bs => bs.filter(b => /^(play|pause)\b/i.test(b.textContent.trim()) || b.matches('.motion-toggle, .video-toggle')).length);
  if (playPause) fails.push(`home: ${playPause} play or pause buttons are still on the page`);
  // Salon Privé's site link goes to its current address.
  const salon = await page.$eval('#site-salon .site-actions a', a => a.href);
  if (salon !== 'https://vipsalonsprive.com/') fails.push(`home: Salon Privé links to ${salon}`);
  await go('#about');
  await page.click('.step-toggle[aria-controls="step-2"]');
  await page.locator('#about').scrollIntoViewIfNeeded();
  await page.waitForTimeout(6000);
  if (await page.$eval('#step-2', r => !r.classList.contains('is-open'))) fails.push('home: How I work moved on by itself');
  // The wheel scrolls the page itself, at once.
  const wheel = await page.evaluate(() => { const e = new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }); document.body.dispatchEvent(e); return e.defaultPrevented; });
  if (wheel) fails.push('home: the wheel is intercepted');
  // The message sheet can be closed while it is still opening.
  await page.evaluate(() => document.querySelector('#mailDialog').showModal());
  await page.waitForTimeout(60);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  if (await page.$eval('#mailDialog', d => d.checkVisibility())) fails.push('home: contact sheet did not close mid-opening');
  // Sending, as a visitor does it: open the form from the Message me button, type, press Send. Web3Forms is mocked,
  // so no real message goes out. Empty or invalid fields block the send and shake.
  let mode = 'ok';
  const bodies = [];
  await page.route('https://api.web3forms.com/**', async r => {
    bodies.push(r.request().postData() || '');
    await new Promise(done => setTimeout(done, 400)); // long enough to see the spinner
    mode === 'abort' ? r.abort() : r.fulfill({ json: { success: mode === 'ok' } });
  });
  const openMail = async () => { await page.locator('.mail-open:visible').first().click(); await page.waitForTimeout(400); };
  const typeAll = async values => { for (const [id, v] of Object.entries(values)) { await page.click('#' + id); await page.keyboard.type(v); } };
  await openMail();
  if (!(await page.$eval('#mailDialog', d => d.open && document.activeElement.id === 'mailName'))) fails.push('home: Message me did not open the form on the name field');
  await page.click('.mail-send');
  if (!(await page.$eval('#mailName', i => i.classList.contains('shake'))) || bodies.length) fails.push('home: empty contact field did not block the send and shake');
  await typeAll({ mailName: 'Ada Lovelace', mailEmail: 'ada@', mailSubject: 'Dashboard project', mailMessage: 'Can we talk about a Power BI build?' });
  await page.click('.mail-send');
  if (!(await page.$eval('#mailEmail', i => i.classList.contains('shake'))) || bodies.length) fails.push('home: an invalid email did not block the send and shake');
  await page.fill('#mailEmail', '');
  await typeAll({ mailEmail: 'ada@example.com' });
  await page.click('.mail-send');
  await page.waitForTimeout(100);
  const sending = await page.$eval('.mail-send', b => b.disabled && b.classList.contains('is-sending') && getComputedStyle(b.querySelector('.mail-spinner')).display !== 'none');
  await page.waitForTimeout(700);
  const sentOk = await page.evaluate(() => !document.querySelector('#mailDone').hidden && document.activeElement.id === 'mailDoneTitle'
    && ['mailName', 'mailEmail', 'mailSubject', 'mailMessage'].every(id => !document.getElementById(id).value));
  const body = bodies[0] || '';
  const carried = ['name', 'email', 'subject', 'message', 'access_key'].every(k => body.includes(`name="${k}"`)) && body.includes('Ada Lovelace') && body.includes('ada@example.com');
  if (bodies.length !== 1 || !sending || !sentOk || !carried) fails.push(`home: contact form send ${JSON.stringify({ requests: bodies.length, sending, sentOk, carried })}`);
  await page.click('#mailDoneClose');
  await page.waitForTimeout(400);
  // A refused or failed send says so, keeps what was typed and lets them try again.
  for (const failure of ['refused', 'abort']) {
    mode = failure;
    await openMail();
    await typeAll({ mailName: 'Ada', mailEmail: 'ada@example.com', mailSubject: 'Hi', mailMessage: 'Test' });
    await page.click('.mail-send');
    await page.waitForTimeout(800);
    const kept = await page.evaluate(() => /did not send/.test(document.querySelector('#mailStatus').textContent)
      && !document.querySelector('.mail-send').disabled && document.querySelector('#mailName').value === 'Ada');
    if (!kept) fails.push(`home: a ${failure} send did not show the error and keep the text`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    await page.$eval('#mailForm', f => f.reset());
  }
  check('home');
}

// Hero workflow layout at 1440 (still, under reduced motion): every workflow and every chapter the + adds keeps
// each step's label clear of the next step, and the first workflow fits its stage at rest, so nothing is clipped.
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await page.goto(BASE + '/#work', { waitUntil: 'load' });
  await page.waitForTimeout(1200);
  const layout = await page.evaluate(() => {
    const view = document.querySelector('.flow-view[data-flow="hero"]');
    const tight = [], wide = [];
    for (let i = 0; i < 3; i++) {
      window.showHeroFlow(view, i);
      if (Number(view.dataset.extent) > view.flow.w) wide.push(`${i}: ${view.dataset.extent}`);
      for (let c = 0; c <= (view.flow.more?.length || 0); c++) {
        if (c) view.querySelector('.flow-more').click();
        const k = parseFloat(getComputedStyle(view).getPropertyValue('--k'));
        const items = [...view.querySelectorAll('.flow-node')].filter(n => !n.hidden).map(n => {
          const label = n.querySelector('.flow-label');
          const range = document.createRange();
          if (label) range.selectNodeContents(label);
          return { name: label?.textContent, text: label?.textContent ? range.getBoundingClientRect() : null, box: n.firstElementChild.getBoundingClientRect() };
        });
        for (const a of items) for (const b of items) {
          if (!a.text || a === b) continue;
          for (const r of [b.box, b.text].filter(Boolean)) {
            const sameRow = a.text.top < r.bottom && r.top < a.text.bottom;
            if (sameRow && r.left >= a.text.right - 2 && (r.left - a.text.right) / k < 24) tight.push(`${a.name} → ${b.name ?? 'the +'}`);
          }
        }
      }
    }
    return { tight: [...new Set(tight)], wide };
  });
  if (layout.tight.length || layout.wide.length) fails.push(`hero workflow: steps too close or wider than the stage ${JSON.stringify(layout)}`);
  await page.close();
  // With motion: the loop starts while the Work view is hidden (0 wide). Opening Work starts it over, measured,
  // so each step sits centred on its place and the request box is centred in the frame.
  const moving = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await moving.goto(BASE + '/', { waitUntil: 'load' });
  await moving.waitForTimeout(2500);
  await moving.$eval('a[href="#work"]', a => a.click());
  await moving.waitForTimeout(1500);
  const fresh = await moving.evaluate(() => {
    const view = document.querySelector('.flow-view[data-flow="hero"]');
    const off = [...view.querySelectorAll('.flow-node')].filter(n => Math.abs(new DOMMatrix(getComputedStyle(n).transform).m41 + n.offsetWidth / 2) > 1).map(n => n.dataset.id);
    const box = view.querySelector('.flow-prompt').getBoundingClientRect(), frame = view.getBoundingClientRect();
    return { off, promptOff: Math.round(box.left + box.width / 2 - (frame.left + frame.width / 2)) };
  });
  if (fresh.off.length || Math.abs(fresh.promptOff) > 2) fails.push(`hero workflow: stale layout after opening Work ${JSON.stringify(fresh)}`);
  await moving.close();
}

// Experience at 1440x900: the logo box starts level with the first job, stays in view, and shows the logo of
// the job whose top has reached it, the last job's at the page end.
{
  const { page, check } = await open('/#experience');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(400);
  const rest = await page.evaluate(() => Math.abs(document.querySelector('.exp-frame').getBoundingClientRect().top - document.querySelector('.jobs .job').getBoundingClientRect().top));
  if (rest > 2) fails.push(`experience: logo box starts ${rest}px off the first job`);
  const jobs = await page.$$eval('.jobs .job', j => j.length);
  await page.mouse.move(700, 450);
  for (let i = 0; i < jobs; i++) {
    const top = await page.$eval(`.jobs .job:nth-child(${i + 1})`, el => el.getBoundingClientRect().top);
    await page.mouse.wheel(0, top - 110);
    await page.waitForTimeout(900);
    const r = await page.evaluate(i => {
      const f = document.querySelector('.exp-frame').getBoundingClientRect();
      const shot = document.querySelector('.exp-shot.is-on');
      // The logo names the same company as the job being read.
      const org = document.querySelectorAll('.jobs .job .job-org')[i].textContent;
      const company = ['Daylight Studio', 'Citi', 'BE3', 'Rizal'].find(name => org.includes(name));
      return { on: shot?.dataset.job, logo: shot?.alt, matches: !!company && shot?.alt.includes(company), inView: f.top >= 0 && f.bottom <= innerHeight };
    }, i);
    if (r.on !== String(i) || !r.matches || !r.inView) fails.push(`experience: job ${i} in view shows ${JSON.stringify(r)}`);
  }
  // A tall screen can't scroll the last jobs up to the box, but scrolling to the end still shows every logo in turn
  // (BE3 used to be skipped at 1920x1080).
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);
  const seen = [];
  const end = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  for (let y = 0; y <= end + 40; y += 40) {
    const on = await page.evaluate(y => { window.scrollTo(0, y); return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(document.querySelector('.exp-shot.is-on')?.dataset.job)))); }, y);
    if (seen.at(-1) !== on) seen.push(on);
  }
  if (seen.join() !== [...Array(jobs).keys()].join()) fails.push(`experience: scrolling a 1920x1080 screen shows logos ${seen.join(' > ')}`);
  // On a phone there is no side box: each job card shows its own company's logo as it scrolls by.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  const phoneLogos = [];
  for (const job of await page.$$('.jobs .job')) {
    await job.scrollIntoViewIfNeeded();
    phoneLogos.push(await job.$eval('.job-logo', img => new Promise(r => {
      const done = () => r(img.checkVisibility() && img.naturalWidth > 0 && img.getBoundingClientRect().height === 40);
      img.complete ? done() : img.addEventListener('load', done, { once: true });
    })));
  }
  if (phoneLogos.length !== jobs || phoneLogos.includes(false)) fails.push(`experience: phone job logos ${JSON.stringify(phoneLogos)}`);
  if (await page.$eval('.exp-panel', p => p.checkVisibility())) fails.push('experience: the side logo box shows on a phone');
  await page.setViewportSize({ width: 1440, height: 900 });
  if (await page.$eval('.job-logo', l => l.checkVisibility())) fails.push('experience: job card logos show beside the side box on desktop');
  check('experience');
}

// 404 page is styled.
{
  const { page, check } = await open('/404.html');
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  if (bg === 'rgba(0, 0, 0, 0)') fails.push('404: stylesheet did not load');
  if (await page.$('h1 em, .label')) fails.push('404: a label or accent word is back');
  check('404');
}

// Food dashboard draws its charts.
{
  const { page, check } = await open('/projects/food-affordability/');
  if (!(await page.$$eval('svg', s => s.length > 2))) fails.push('food: charts did not render');
  const look = await page.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.querySelector('h1')).fontFamily].join());
  if (!look.startsWith('rgb(238, 241, 246)') || /Georgia/.test(look)) fails.push(`food: look ${look}`);
  check('food');
}

// AP builder: a workflow whose text fields all carry HTML must not run any of it.
{
  const { page, check } = await open('/projects/ap-reporting-agent-flow/');
  const fonts = await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family.replace(/['"]/g, '')); });
  if (!fonts.includes('Satoshi')) fails.push(`ap: Satoshi did not load (${fonts})`);
  // An empty run log offers the run; Delete stays apart from the everyday buttons.
  if (!(await page.$('#log .empty [data-run]'))) fails.push('ap: the empty log has no call to action');
  await page.locator('.node').nth(1).click({ force: true });
  const apart = await page.evaluate(() => document.querySelector('#s_del').getBoundingClientRect().top - document.querySelector('#s_dup').getBoundingClientRect().bottom);
  if (apart < 20) fails.push(`ap: Delete is ${apart}px from Duplicate`);
  await page.locator('.node').first().click({ force: true });
  await page.$eval('#s_name', e => { e.value += ' '; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.waitForTimeout(600);
  const wf = JSON.parse(await page.evaluate(() => localStorage.getItem('ap-agent-flow.v2')));
  const payload = '"><img src=x onerror="window.__p=1"><b>';
  const keep = new Set(['id', 'uid', 'kind', 'lane', 'color']);
  const poison = o => { for (const k in o) {
    if (typeof o[k] === 'string' && !keep.has(k)) o[k] = payload + o[k];
    else if (o[k] && typeof o[k] === 'object') poison(o[k]);
  } };
  poison(wf);
  await page.evaluate(w => localStorage.setItem('ap-agent-flow.v2', JSON.stringify(w)), wf);
  await page.reload(); await page.waitForTimeout(800);
  await page.click('#runBtn');
  // The run pauses for a person to approve the report.
  await page.waitForSelector('#apOk', { state: 'visible', timeout: 60000 }).then(b => b.click())
    .catch(() => fails.push('ap: approval step never appeared'));
  // The run ends when every node shows a status badge and the button reads Execute again.
  await page.waitForFunction(() => document.querySelector('#runBtn span').textContent.includes('Execute')
    && document.querySelectorAll('.node .badge svg').length >= document.querySelectorAll('.node').length - 1,
    null, { timeout: 120000 }).catch(() => fails.push('ap: run did not finish'));
  const tabs = await page.$$eval('.tabs button', b => b.map(x => x.dataset.tab));
  for (let i = 0; i < await page.locator('.node').count(); i++) {
    await page.locator('.node').nth(i).click({ force: true });
    for (const t of tabs) await page.click(`.tabs button[data-tab="${t}"]`);
  }
  if (await page.evaluate(() => window.__p)) fails.push('ap: imported workflow text ran as HTML');
  // A bad ID must be rejected on load.
  wf.nodes[1].uid = 'x" onmouseover="window.__p=1';
  await page.evaluate(w => localStorage.setItem('ap-agent-flow.v2', JSON.stringify(w)), wf);
  await page.reload(); await page.waitForTimeout(800);
  if (await page.evaluate(() => document.body.innerHTML.includes('onmouseover'))) fails.push('ap: unsafe node ID was accepted');
  check('ap');
}

// Devices: every page on phones, tablets and desktops, in Chrome's and Safari's engines. Files are served through the
// browser as https://site.test, because Safari upgrades this site's http requests and localhost has no https.
{
  const types = { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', woff2: 'font/woff2', webm: 'video/webm' };
  const safari = await webkit.launch().catch(() => null);
  if (!safari) console.log('Safari engine not installed (npx playwright install webkit): its checks were skipped.');
  const phone = (width, height) => ({ viewport: { width, height }, isMobile: true, hasTouch: true });
  const list = [['small phone', safari, phone(320, 568)], ['iPhone', safari, devices['iPhone 15']], ['iPhone sideways', safari, devices['iPhone 15 landscape']],
    ['Pixel', browser, devices['Pixel 7']], ['fold', browser, phone(344, 882)], ['iPad', safari, devices['iPad Mini']], ['iPad sideways', safari, devices['iPad Mini landscape']],
    ['laptop', browser, { viewport: { width: 1280, height: 720 } }], ['wide screen', safari, { viewport: { width: 2560, height: 1440 } }]];
  for (const [device, engine, options] of list) {
    if (!engine) continue;
    const { defaultBrowserType, ...context } = options;
    for (const path of ['/', '/404.html', '/projects/ap-reporting-agent-flow/', '/projects/food-affordability/']) {
      const page = await engine.newPage(context);
      const label = `${device} ${path}`;
      page.on('pageerror', e => fails.push(`${label}: ${e.message.slice(0, 120)}`));
      await page.route('https://site.test/**', async route => {
        const at = decodeURIComponent(new URL(route.request().url()).pathname).slice(1);
        const file = at === '' || at.endsWith('/') ? at + 'index.html' : at;
        const body = await readFile(file).catch(() => null);
        await route.fulfill(body ? { body, contentType: types[file.split('.').pop()], headers: { 'access-control-allow-origin': '*' } } : { status: 404 });
      });
      await page.goto('https://site.test' + path, { waitUntil: 'load' });
      await page.waitForTimeout(1500);
      const seen = await page.evaluate(() => {
        const touch = matchMedia('(pointer: coarse)').matches;
        const inText = el => getComputedStyle(el).display === 'inline' && el.parentElement.textContent.trim() !== el.textContent.trim();
        const shown = el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
        // Nodes on the AP canvas can be zoomed; a checkbox takes the size of its label.
        const controls = [...document.querySelectorAll('a, button, summary, select, textarea, input:not([type=checkbox])')]
          .filter(el => shown(el) && !inText(el) && !el.closest('.skip-link, .sr-only, .inner, .flow-view'));
        return {
          wide: document.documentElement.scrollWidth > innerWidth,
          small: controls.filter(el => { const r = el.getBoundingClientRect(); const least = touch ? 44 : 22; return Math.round(r.width) < least || Math.round(r.height) < least; }).map(el => el.textContent.trim().slice(0, 20) || el.id),
          zooms: touch ? controls.filter(el => el.matches('input:not([type=date]), select, textarea') && parseFloat(getComputedStyle(el).fontSize) < 16).length : 0,
          tiny: [...document.querySelectorAll('body *')].filter(el => shown(el) && !el.closest('svg, .flow-view') && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(el).fontSize) < 12).length
        };
      });
      if (seen.wide) fails.push(`${label}: wider than the screen`);
      if (seen.small.length) fails.push(`${label}: targets too small: ${seen.small.slice(0, 5).join(' | ')}`);
      if (seen.zooms) fails.push(`${label}: ${seen.zooms} fields make a phone zoom in`);
      if (seen.tiny) fails.push(`${label}: ${seen.tiny} texts under 12px`);
      // The dashboard on every screen: a sidebar beside the view from 768px; below that, Menu slides the same
      // panel in, a view link shows its view and closes it, and a tap on the dimmed page closes it too.
      if (path === '/') {
        const panel = () => page.$eval('#navPanel', el => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), shown: el.checkVisibility({ visibilityProperty: true }) && r.right > 0 }; });
        const sideBySide = await page.evaluate(() => innerWidth >= 768);
        if (sideBySide) {
          const p = await panel();
          const mainLeft = await page.$eval('main', m => m.getBoundingClientRect().left);
          if (!p.shown || mainLeft < p.right) fails.push(`${label}: sidebar ${JSON.stringify({ ...p, mainLeft })}`);
        } else {
          const closed = await panel();
          await page.tap('#navToggle');
          await page.waitForTimeout(400);
          const opened = await panel();
          const items = await page.$$eval('#navLinks > a', els => els.filter(el => el.checkVisibility()).length);
          await page.tap('#navLinks > a[href="#skills"]');
          await page.waitForTimeout(400);
          const view = await page.$$eval('main > section', s => s.filter(x => !x.hidden).map(x => x.id).join());
          const afterLink = await panel();
          await page.tap('#navToggle');
          await page.waitForTimeout(400);
          await page.touchscreen.tap(page.viewportSize().width - 10, 400);
          await page.waitForTimeout(400);
          const afterTap = await panel();
          if (closed.shown || !opened.shown || opened.left !== 0 || items !== 7 || view !== 'skills' || afterLink.shown || afterTap.shown) {
            fails.push(`${label}: drawer ${JSON.stringify({ closed, opened, items, view, afterLink, afterTap })}`);
          }
        }
      }
      await page.close();
    }
  }
  await safari?.close();
}

await browser.close();
console.log(fails.join('\n') || 'All browser checks passed.');
process.exit(fails.length ? 1 : 0);
