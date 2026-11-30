// Rebuilds the link preview image (assets/brand/og-image.jpg) from the live hero, so it always matches the site's style.
// Run from the repo root after any visual change: node scripts/og-image.mjs
// Needs Playwright; set PLAYWRIGHT to its index.mjs path if it is installed globally.
// After running, bump ?v= on og:image and twitter:image in index.html so LinkedIn and others refetch it.
import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: 'reduce' });
await page.goto(pathToFileURL('index.html').href, { waitUntil: 'load' });
// Drop the nav and the availability line so the claim, actions, proof and portrait fill the frame.
await page.addStyleTag({ content: 'header, .skip-link, .hero-portrait .status { display: none !important } .hero { padding-top: 44px !important; padding-bottom: 0 !important } .hero-sub { max-width: 34em }' });
await page.waitForTimeout(1500);
await page.screenshot({ path: 'assets/brand/og-image.jpg', type: 'jpeg', quality: 88 });
await browser.close();
