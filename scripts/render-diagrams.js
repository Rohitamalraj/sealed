// Render docs/diagrams/*.mmd to SVG with Mermaid 11.4.1 in a headless browser (GitHub's Mermaid
// renderer fails on some of these, so the README embeds the SVGs). Usage: node scripts/render-diagrams.js
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve('docs/diagrams');
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
await page.setContent('<!doctype html><body></body>');
await page.addScriptTag({ url: 'https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.min.js' });
await page.evaluate(() => window.mermaid.initialize({ startOnLoad: false, theme: 'neutral', securityLevel: 'strict' }));
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.mmd'))) {
  const src = fs.readFileSync(path.join(dir, f), 'utf8');
  const svg = await page.evaluate(async ([id, text]) => (await window.mermaid.render(id, text)).svg, [f.replace(/\W/g, ''), src]);
  fs.writeFileSync(path.join(dir, f.replace(/\.mmd$/, '.svg')), svg);
  console.log('rendered', f);
}
await browser.close();
