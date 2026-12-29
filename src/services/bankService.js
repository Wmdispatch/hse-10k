import { SITE_URL } from '../config.js';
import { isNative } from './platform.js';

// The Android app opens the question bank stored inside the APK. When it has internet it asks the
// website for bank_version.json; if that number is higher it downloads the newer bank and keeps it
// in IndexedDB. The highest version on the phone is always the one used.
const DB = 'hse10k_bank';
const STORE = 'bank';

function withStore(mode, action) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(STORE, mode);
      const req = action(tx.objectStore(STORE));
      tx.oncomplete = () => { db.close(); resolve(req.result); };
      tx.onerror = () => { db.close(); reject(tx.error); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

async function getJson(url, options) {
  const r = await fetch(url, options);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

const complete = (q) => q && q.id && q.question && q.topic && Array.isArray(q.options) && q.options.length === 4 &&
  Number.isInteger(q.correct_option_index) && q.correct_option_index >= 0 && q.correct_option_index < 4;

export async function loadBank(base) {
  if (!isNative) return { version: 0, questions: await getJson(`${base}data/questions.json`) };
  const { version } = await getJson(`${base}data/bank_version.json`);
  try {
    const saved = await withStore('readonly', (s) => s.get('current'));
    if (saved && saved.version > version) return saved;
  } catch { /* fall back to the bank inside the app */ }
  return { version, questions: await getJson(`${base}data/questions.json`) };
}

// Returns the newer bank, or null when there is none, no internet, or the download is incomplete.
export async function checkForNewBank(currentVersion) {
  try {
    const info = await getJson(`${SITE_URL}data/bank_version.json`, { cache: 'no-store' });
    if (!Number.isInteger(info.version) || info.version <= currentVersion) return null;
    const questions = await getJson(`${SITE_URL}data/questions.json?v=${info.version}`);
    if (!Array.isArray(questions) || questions.length !== info.count || !questions.every(complete)) return null;
    const next = { version: info.version, questions };
    try {
      await withStore('readwrite', (s) => s.put(next, 'current'));
    } catch { /* no room to keep it: still usable now */ }
    return next;
  } catch {
    return null;
  }
}
