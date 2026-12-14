// Rebuilds the link preview image (assets/brand/og-image.jpg) from the live hero, so it always matches the site's style.
// Run from the repo root after any visual change: node scripts/og-image.mjs
// Needs Playwright; set PLAYWRIGHT to its index.mjs path if it is installed globally.
// After running, bump ?v= on og:image and twitter:image in index.html so LinkedIn and others refetch it.
import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: 'reduce' });
await page.goto(pathToFileURL('index.html').href, { waitUntil: 'load' });
// Drop the nav, the contact links under the name and the overview cards (cut off at 630px) so the claim, tools, issuers and portrait fill the frame.
await page.addStyleTag({ content: 'header, .skip-link, .hero-portrait .side-links, .bento { display: none !important } .hero { padding-top: 120px !important; padding-bottom: 0 !important }' +
  // 1200px wide is dashboard width: drop the sidebar's room and bring back the portrait and issuers it carries.
  ' body { padding-left: 0 !important } .hero .hero-grid { grid-template-columns: minmax(0, 1fr) minmax(220px, 300px) !important } .hero .hero-portrait { display: block !important } .hero .hero-certs { display: flex !important }' });
await page.waitForTimeout(1500);
await page.screenshot({ path: 'assets/brand/og-image.jpg', type: 'jpeg', quality: 88 });
await browser.close();
