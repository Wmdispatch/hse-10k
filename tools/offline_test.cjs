// Installs the APK on a connected virtual phone that has never been online with this app,
// and checks that everything works in airplane mode. Needs adb and playwright.
const { execFileSync, execSync } = require('child_process');
const fs = require('fs');
const { _android } = require('playwright');

const PKG = 'com.wmdispatch.hse10k.offline';
const OUT = 'test-output';
const COUNT = JSON.parse(fs.readFileSync('public/data/bank_version.json')).count;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sh = (...a) => execFileSync('adb', ['shell', ...a]).toString();
const ok = (cond, name, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name} ${extra}`);
  if (!cond) throw new Error(`Failed: ${name}`);
};
const shot = (name) => fs.writeFileSync(`${OUT}/${name}.png`, execSync('adb exec-out screencap -p', { maxBuffer: 5e7 }));

// The test tool can't do real taps on a 2020 WebView, so press the button from inside the page there
const tap = async (page, sel) => (await page.evaluate(() => Number(navigator.userAgent.match(/Chrome\/(\d+)/)[1])) < 90
  ? page.dispatchEvent(sel, 'click') : page.click(sel));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  sh('cmd', 'connectivity', 'airplane-mode', 'enable');
  // Slow virtual phones show "Pixel Launcher isn't responding" over the app; that is not part of this test
  sh('settings', 'put', 'global', 'hide_error_dialogs', '1');
  sh('svc', 'wifi', 'disable');
  sh('svc', 'data', 'disable');
  await sleep(5000);
  let online = true;
  try { sh('ping', '-c', '1', '-W', '3', '8.8.8.8'); } catch { online = false; }
  ok(!online, 'phone has no internet');

  execFileSync('adb', ['install', '-r', 'apk/HSE10K-test.apk'], { stdio: 'inherit' });
  const [device] = await _android.devices();
  const open = async () => {
    sh('am', 'start', '-W', '-n', `${PKG}/.MainActivity`);
    const page = await (await device.webView({ pkg: PKG }, { timeout: 60000 })).page();
    page.setDefaultTimeout(60000);
    await page.waitForSelector('.stats-grid');
    return page;
  };
  const bank = (page) => page.textContent('.workspace-pill small');

  let page = await open();
  ok((await bank(page)).includes(COUNT.toLocaleString('en-US')), 'first launch offline shows the full bank', await bank(page));
  ok(await page.evaluate(() => location.origin) === 'https://localhost', 'app runs from inside the APK');
  console.log('INFO  navigator.onLine =', await page.evaluate(() => navigator.onLine));
  let fonts = [];
  for (let i = 0; i < 20 && !fonts.includes('loaded'); i += 1) {
    await sleep(1000);
    fonts = await page.evaluate(() => { const l = []; document.fonts.forEach((f) => l.push(f.status)); return l; });
  }
  shot('1-first-launch-offline');
  console.log('INFO  WebView', await page.evaluate(() => navigator.userAgent.match(/Chrome\/\S+/)[0]));
  // Looks only: a very old Android System WebView (83, from 2020) falls back to the phone's own font
  console.log(`INFO  app fonts ${fonts.includes('loaded') ? 'loaded' : 'not used, phone font shown instead'}`);

  await tap(page, 'text=/Quick Practice/');
  for (let i = 0; i < 3; i += 1) {
    await tap(page, '.option-btn >> nth=0');
    await page.waitForSelector('.citation-box');
    if (i === 0) { await sleep(500); shot('2-practice-answer'); }
    await tap(page, 'text=/^\\s*Next/');
  }
  await tap(page, 'button:has-text("Submit")');
  await tap(page, 'text=Submit and see results');
  await page.waitForSelector('text=/SESSION COMPLETE/');
  ok(true, 'practice session works');

  await tap(page, '.mob-tab >> nth=2');
  await tap(page, 'text=/Timed Exam \\d+/');
  await page.waitForSelector('.timer-pill');
  await tap(page, '.option-btn >> nth=1');
  ok(await page.locator('.citation-box').count() === 0, 'exam hides answers until submit');
  await tap(page, 'button:has-text("Submit")');
  await tap(page, 'text=Submit and see results');
  await page.waitForSelector('text=/SESSION COMPLETE/');
  ok(true, 'timed exam works');

  await tap(page, '.mob-tab >> nth=3');
  await page.waitForSelector('.ms-card');
  ok(true, 'Master Series opens');
  shot('3-master-series');

  await sleep(3000); // let the phone write to storage
  sh('am', 'force-stop', PKG);
  await sleep(1500);
  page = await open();
  const answered = await page.evaluate(() => Object.keys(JSON.parse(localStorage.hse10k_progress_v3).attempts).length);
  ok(answered === 4, 'progress is still there after closing the app', `(${answered} answers)`);

  await tap(page, '.mobile-menu');
  await tap(page, '.nav-link:has-text("Settings")');
  await page.waitForSelector('text=Export progress');
  shot('4-settings');
  await tap(page, 'button:has-text("Export")');
  await sleep(5000);
  shot('5-export');
  const files = sh('ls', '/sdcard/Documents');
  const name = files.split(/\s+/).find((f) => /^hse10k-progress-backup-.*\.json$/.test(f));
  ok(!!name, 'Export saves a backup in Documents', name);
  const backup = JSON.parse(sh('cat', `/sdcard/Documents/${name}`));
  ok(Object.keys(backup.attempts).length === 4, 'backup holds all answers');
  sh('am', 'force-stop', PKG);

  // The version that is given out is the release build: same check, signed here with a throwaway key
  const sdk = process.env.ANDROID_HOME;
  const tools = `${sdk}/build-tools/${fs.readdirSync(`${sdk}/build-tools`).filter((d) => /^3[4-9]/.test(d)).sort().pop()}`;
  execSync('keytool -genkeypair -keystore /tmp/t.jks -storepass throwaway -alias t -keyalg RSA -validity 2 -dname CN=test');
  execSync(`${tools}/zipalign -f 4 apk/HSE10K-unsigned.apk /tmp/r.apk && ${tools}/apksigner sign --ks /tmp/t.jks --ks-pass pass:throwaway /tmp/r.apk`);
  execFileSync('adb', ['uninstall', PKG]);
  execFileSync('adb', ['install', '/tmp/r.apk'], { stdio: 'inherit' });
  sh('am', 'start', '-W', '-n', `${PKG}/.MainActivity`);
  let text = '';
  for (let i = 0; i < 12 && !text.includes(COUNT.toLocaleString('en-US')); i += 1) {
    await sleep(5000);
    try { sh('uiautomator', 'dump', '/sdcard/ui.xml'); text = sh('cat', '/sdcard/ui.xml'); } catch { /* screen still changing */ }
  }
  shot('6-release-first-launch-offline');
  ok(text.includes(COUNT.toLocaleString('en-US')), 'release build opens offline with the full bank');
  sh('input', 'keyevent', 'KEYCODE_HOME');
  await device.close();
})().then(() => process.exit(0), (e) => { console.error(e); try { shot('failure'); } catch { /* no screen */ } process.exit(1); });
