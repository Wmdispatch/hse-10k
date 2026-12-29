// Opens the packed update (dist/app) in Chrome and uses it, before it is published to the website and the phones.
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require(process.env.CHROME ? 'playwright-core' : 'playwright');

const DIR = fs.mkdtempSync('/tmp/web-test-');
const info = JSON.parse(fs.readFileSync('dist/app/update.json'));
const zip = `dist/app/hse10k-${info.version}.zip`;
const COUNT = JSON.parse(fs.readFileSync('public/data/bank_version.json')).count;
const ok = (cond, name) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`);
  if (!cond) throw new Error(`Failed: ${name}`);
};
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

(async () => {
  ok(crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex') === info.sha256, 'checksum fits the file');
  execFileSync('unzip', ['-q', zip, '-d', DIR]);
  ok(JSON.parse(fs.readFileSync(`${DIR}/data/questions.json`)).length === COUNT, 'number of questions is as announced');
  const server = http.createServer((req, res) => {
    const file = path.join(DIR, path.normalize(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    if (!fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  const page = await browser.newPage({ viewport: { width: 393, height: 851 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForSelector('.stats-grid');
  ok((await page.textContent('.workspace-pill small')).includes(COUNT.toLocaleString('en-US')), 'opens with the full bank');
  await page.click('text=/Quick Practice/');
  await page.click('.option-btn >> nth=0');
  await page.waitForSelector('.citation-box');
  ok(true, 'a question can be answered');
  await page.click('.mob-tab >> nth=3');
  await page.waitForSelector('.ms-card');
  ok(true, 'Master Series opens');
  for (const name of ['Settings', 'Analytics', 'Source Documents', 'Achievements']) {
    await page.click('.mobile-menu');
    await page.click(`.nav-link:has-text("${name}")`);
    await page.waitForSelector(`.nav-link.active:has-text("${name}")`, { state: 'attached' });
    ok(await page.locator('.content h1, .content h2, .content h3').count() > 0, `${name} opens`);
  }
  ok(errors.length === 0, `no errors on the pages ${errors.join('; ')}`);
  await browser.close();
  server.close();
})().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
