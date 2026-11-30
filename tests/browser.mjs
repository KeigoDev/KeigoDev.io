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
  // The hero's certification row: five issuer marks that load, each named, linking to the certificates.
  const certs = await page.$eval('.hero-certs', row => ({
    marks: [...row.querySelectorAll('img')].filter(img => img.complete && img.naturalWidth && img.alt).length,
    target: !!document.querySelector(row.getAttribute('href')), text: row.textContent
  }));
  if (certs.marks !== 5 || !certs.target || !certs.text.includes('Certified by')) fails.push(`home: certification row ${JSON.stringify(certs)}`);
  // The whole How I work canvas is visible at every step, and runs in the site's pink.
  const method = await page.$$eval('.flow-view[data-flow="method"] .flow-node', nodes => nodes.map(n => Number(getComputedStyle(n).opacity)));
  if (Math.min(...method) < 0.35) fails.push('home: How I work hides part of its workflow');
  const run = await page.$eval('.flow-view[data-flow="method"]', v => getComputedStyle(v).getPropertyValue('--pink').trim());
  if (run !== '#ff91ac') fails.push(`home: How I work runs in ${run}`);
  // All 26 tools are listed without opening anything.
  const tools = await page.$$eval('#toolGroups .tile', t => t.filter(x => x.checkVisibility()).length);
  if (tools !== 26) fails.push(`home: ${tools} of 26 tools on show`);
  // The main project is the largest picture in its section.
  const sizes = await page.$$eval('.deck .project-media', m => m.map(x => x.getBoundingClientRect().width * x.getBoundingClientRect().height));
  if (Math.max(...sizes) !== sizes[0]) fails.push('home: the first project is not the largest');
  // The contact sheet is solid.
  const sheet = await page.$eval('#mailDialog', d => { const s = getComputedStyle(d); return [s.backdropFilter, s.backgroundImage, s.backgroundColor].join(); });
  if (sheet !== 'none,none,rgb(250, 251, 253)') fails.push(`home: contact sheet is not solid (${sheet})`);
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
  // The Work panel: the button opens it, every tile points at a real project card, a tile closes it,
  // and Esc closes it with focus back on the button.
  // Opened from the keyboard: focusing the bar brings it back even when it has slid away on scroll.
  await page.focus('#workToggle');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  const work = await page.evaluate(() => ({
    open: document.querySelector('#workPanel').classList.contains('is-open') && document.querySelector('#workToggle').getAttribute('aria-expanded') === 'true',
    tiles: document.querySelectorAll('.work-tile').length,
    missing: [...document.querySelectorAll('.work-tile')].map(a => a.getAttribute('href')).filter(h => !document.querySelector(h))
  }));
  await page.click('.work-tile[href="#p-aml"]');
  const closedByTile = await page.$eval('#workPanel', p => !p.classList.contains('is-open'));
  await page.focus('#workToggle');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  await page.focus('.work-tile');
  await page.keyboard.press('Escape');
  const closedByEsc = await page.evaluate(() => !document.querySelector('#workPanel').classList.contains('is-open') && document.activeElement.id === 'workToggle');
  if (!work.open || work.tiles !== 6 || work.missing.length || !closedByTile || !closedByEsc) fails.push(`home: work panel ${JSON.stringify({ ...work, closedByTile, closedByEsc })}`);
  await page.click('.step-toggle[aria-controls="step-3"]');
  if (await page.$eval('#step-3', r => !r.classList.contains('is-open'))) fails.push('home: How I work step did not open');
  // Dropdowns animate their height where the browser supports it.
  const smooth = await page.$eval('.faq-list details', d => getComputedStyle(d, '::details-content').transitionProperty);
  if (!smooth.includes('block-size')) fails.push(`home: dropdowns do not animate height (${smooth})`);
  // Website tabs slide from the side you move toward: back to the first tab wipes in from the left.
  await page.locator('#clients').scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);
  const tabs = await page.$$('.site-tab');
  await tabs[1].click();
  await page.waitForTimeout(100);
  await tabs[0].click();
  const wipe = await page.$eval('.site-shot.is-on', s => s.style.clipPath);
  if (!/^inset\(0% [\d.]+% 0% 0%\)$/.test(wipe)) fails.push(`home: earlier site tab did not slide from the left (${wipe})`);
  // Whatever moves by itself can be stopped, and nothing moves on without the visitor.
  for (const button of await page.$$('.motion-toggle')) {
    await button.evaluate(b => b.scrollIntoView({ block: 'center' }));
    const was = await button.textContent();
    await button.click();
    if ((await button.textContent()) === was) fails.push(`home: ${await button.getAttribute('aria-label')} did not toggle`);
  }
  if ((await page.$$('.motion-toggle')).length !== 2) fails.push('home: the hero workflow and the website tour each need a pause button');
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
  // Submitting with empty fields shakes them.
  await page.$eval('#mailForm', f => f.requestSubmit());
  if (!(await page.$eval('#mailName', i => i.classList.contains('shake')))) fails.push('home: empty contact field did not shake');
  await page.route('https://api.web3forms.com/**', r => r.fulfill({ json: { success: true } }));
  await page.evaluate(() => Object.entries({ mailName: 'Test', mailEmail: 'test@example.com', mailSubject: 'Test',
    mailMessage: 'Test message' }).forEach(([id, v]) => { document.getElementById(id).value = v; }));
  const sent = page.waitForRequest('https://api.web3forms.com/**', { timeout: 5000 }).catch(() => null);
  await page.$eval('#mailForm', f => f.requestSubmit());
  if (!(await sent)) fails.push('home: contact form did not send');
  check('home');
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
      await page.close();
    }
  }
  await safari?.close();
}

await browser.close();
console.log(fails.join('\n') || 'All browser checks passed.');
process.exit(fails.length ? 1 : 0);
