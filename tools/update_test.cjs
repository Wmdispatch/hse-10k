// Runs after offline_test.cjs on the same virtual phone, still in airplane mode. A small test website on this computer
// (reached through the adb cable) offers updates, and the app must install the good one and survive the bad ones.
const { execFileSync, execSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const { _android } = require('playwright');

const PKG = 'com.wmdispatch.hse10k.offline';
const OUT = 'test-output';
const SITE = 'http://localhost:8099/';
const COUNT = JSON.parse(fs.readFileSync('public/data/bank_version.json')).count;
const num = (n) => n.toLocaleString('en-US');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sh = (...a) => execFileSync('adb', ['shell', ...a]).toString();
const ok = (cond, name, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name} ${extra}`);
  if (!cond) throw new Error(`Failed: ${name}`);
};
const shot = (name) => fs.writeFileSync(`${OUT}/${name}.png`, execSync('adb exec-out screencap -p', { maxBuffer: 5e7 }));
const tap = async (page, sel) => (await page.evaluate(() => Number(navigator.userAgent.match(/Chrome\/(\d+)/)[1])) < 90
  ? page.dispatchEvent(sel, 'click') : page.click(sel));

// Makes an update from the real one, with a higher version number and a change
const WEB = '/tmp/update-test';
const site = {};
function offer(plus, change, extra = {}) {
  const dir = `${WEB}/${plus}`;
  execFileSync('mkdir', ['-p', dir]);
  execFileSync('unzip', ['-q', 'apk/web.zip', '-d', dir]);
  const old = String(JSON.parse(fs.readFileSync(`${dir}/version.json`)).version);
  const version = Number(old) + plus;
  let seen = 0;
  for (const f of fs.readdirSync(`${dir}/assets`).filter((x) => x.endsWith('.js'))) {
    const js = fs.readFileSync(`${dir}/assets/${f}`, 'utf8');
    seen += js.split(old).length - 1;
    fs.writeFileSync(`${dir}/assets/${f}`, js.replaceAll(old, String(version)));
  }
  if (!seen) throw new Error('version not found in the app code');
  change(dir);
  execSync(`cd ${dir} && zip -qr ../${plus}.zip .`);
  const data = fs.readFileSync(`${WEB}/${plus}.zip`);
  const sha256 = crypto.createHash('sha256').update(data).digest('hex');
  for (const k of Object.keys(site)) delete site[k];
  site['/app/update.json'] = JSON.stringify({ version, native: 1, sha256, size: data.length, ...extra });
  site[`/app/hse10k-${version}.zip`] = data;
}
const asked = [];
const server = http.createServer((req, res) => {
  const p = new URL(req.url, SITE).pathname;
  asked.push(p);
  res.writeHead(site[p] ? 200 : 404);
  res.end(site[p] || '');
});
const zips = () => asked.filter((p) => p.endsWith('.zip')).length;
const fewerQuestions = (n) => (dir) => {
  const q = JSON.parse(fs.readFileSync(`${dir}/data/questions.json`));
  fs.writeFileSync(`${dir}/data/questions.json`, JSON.stringify(q.slice(n)));
};

(async () => {
  await new Promise((r) => { server.listen(8099, '127.0.0.1', r); });
  execFileSync('adb', ['reverse', 'tcp:8099', 'tcp:8099']);
  try { execFileSync('adb', ['uninstall', PKG]); } catch { /* not installed */ }
  execFileSync('adb', ['install', 'apk/HSE10K-test.apk'], { stdio: 'inherit' });
  const [device] = await _android.devices();
  const open = async (count) => {
    sh('am', 'force-stop', PKG);
    await sleep(1500);
    sh('am', 'start', '-W', '-n', `${PKG}/.MainActivity`, '--es', 'site', SITE);
    const page = await (await device.webView({ pkg: PKG }, { timeout: 60000 })).page();
    page.setDefaultTimeout(60000);
    if (count) await shows(page, count);
    return page;
  };
  const shows = (page, count) => page.waitForSelector(`.workspace-pill small:has-text("${num(count)}")`, { state: 'attached', timeout: 120000 });
  const answers = (page) => page.evaluate(() => Object.keys(JSON.parse(localStorage.hse10k_progress_v3).attempts).length);
  const settings = async (page) => {
    await tap(page, '.mobile-menu');
    await tap(page, '.nav-link:has-text("Settings")');
    await page.waitForSelector('text=App updates');
  };

  // 1. A damaged download is refused
  offer(10, () => {}, { sha256: '0'.repeat(64) });
  let page = await open(COUNT);
  await tap(page, 'text=/Quick Practice/');
  await tap(page, '.option-btn >> nth=0');
  await page.waitForSelector('.citation-box');
  await tap(page, '.mob-tab >> nth=0');
  for (let i = 0; i < 30 && !zips(); i += 1) await sleep(1000);
  await sleep(5000);
  ok(zips() > 0 && await page.locator('.update-bar').count() === 0, 'a damaged download is refused');

  // 2. A good update, started with the button
  offer(20, fewerQuestions(1));
  await settings(page);
  await tap(page, 'button:has-text("Check now")');
  await page.waitForSelector('.update-bar');
  await sleep(500);
  shot('7-update-ready');
  await tap(page, '.update-bar button:has-text("Update now")');
  await shows(page, COUNT - 1);
  ok(true, 'the app updates itself with one tap', `(${num(COUNT - 1)} questions)`);
  ok(await answers(page) === 1, 'progress is kept after the update');
  await sleep(3000);
  shot('8-after-update');

  // 3. The update stays without the website
  for (const k of Object.keys(site)) delete site[k];
  page = await open(COUNT - 1);
  ok(await answers(page) === 1, 'the updated app opens with no website, progress kept');

  // 4. A second update opens by itself at the next start
  offer(30, fewerQuestions(2));
  page = await open(COUNT - 1);
  await page.waitForSelector('.update-bar');
  page = await open(COUNT - 2);
  ok(true, 'a downloaded update opens at the next start');
  await sleep(3000);

  // 5. An update that does not open: the app goes back by itself
  offer(40, (dir) => fs.writeFileSync(`${dir}/index.html`, '<!doctype html><title>broken</title><body>broken</body>'));
  page = await open(COUNT - 2);
  await page.waitForSelector('.update-bar');
  page = await open();
  await page.waitForSelector('text=broken');
  await shows(page, COUNT - 2);
  ok(true, 'after a broken update the app goes back to the last good copy by itself');
  ok(await answers(page) === 1, 'progress is kept after going back');
  shot('9-after-broken-update');
  await sleep(3000);
  const before = zips();
  page = await open(COUNT - 2);
  await sleep(5000);
  ok(zips() === before && await page.locator('.update-bar').count() === 0, 'the broken update is not offered again');

  // 6. An update that needs a new APK is not installed, only announced
  offer(50, () => {}, { native: 99 });
  page = await open(COUNT - 2);
  await settings(page);
  await page.waitForSelector('text=/needs a new app file/');
  ok(zips() === before, 'an update that needs a new APK is only announced');
  shot('10-needs-new-apk');

  // 7. Installing an APK over it: the copy inside the APK is used, progress stays
  for (const k of Object.keys(site)) delete site[k];
  await sleep(3000);
  execFileSync('adb', ['install', '-r', 'apk/HSE10K-test.apk'], { stdio: 'inherit' });
  page = await open(COUNT);
  ok(await answers(page) === 1, 'a new APK replaces the downloaded copy and keeps progress');
  await device.close();
})().then(() => process.exit(0), (e) => { console.error(e); try { shot('failure-update'); } catch { /* no screen */ } process.exit(1); });
