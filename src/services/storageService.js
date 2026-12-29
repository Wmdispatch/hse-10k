import { isNative } from './platform.js';

// Progress is kept small (answers, bookmarks, history) under one key.
// Imported questions are kept under a separate key so a large import
// can never block progress from saving.
const STORAGE_KEY = 'hse10k_progress_v3';
const CUSTOM_KEY = 'hse10k_custom_questions_v1';
const OLD_KEY = 'aramco_hse_10k_state_v2';

export const defaultState = {
  user: {
    authenticated: true,
    name: 'HSE Candidate',
    role: 'HSE Officer / Supervisor',
    email: '',
    dailyTarget: 50,
    language: 'English'
  },
  dark: true,
  notifications: { studyReminders: true },
  bookmarks: [],
  attempts: {},
  history: [],
  customBatches: [],
  practiceSize: 20,
  examSize: 50
};

function merge(parsed) {
  return {
    ...defaultState,
    ...parsed,
    user: { ...defaultState.user, ...(parsed.user || {}) },
    notifications: { ...defaultState.notifications, ...(parsed.notifications || {}) }
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(OLD_KEY);
    if (!raw) return defaultState;
    const parsed = JSON.parse(raw);
    delete parsed.customQuestions;
    return merge(parsed);
  } catch {
    return defaultState;
  }
}

// Returns true when saved, false when the device refused (storage full or blocked).
export function saveState(state) {
  try {
    const { customQuestions, ...rest } = state;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rest));
    return true;
  } catch {
    return false;
  }
}

// Drop any stored imported question that is not plain text (protects against older bad imports)
const isText = (v) => typeof v === 'string' && v.trim() !== '';
const usable = (q) => q && typeof q === 'object' && isText(q.id) && isText(q.question) &&
  Array.isArray(q.options) && q.options.length === 4 && q.options.every(isText) &&
  Number.isInteger(q.correct_option_index) && q.correct_option_index >= 0 && q.correct_option_index < 4 &&
  ['topic', 'explanation', 'source_abbr', 'section', 'source_quote', 'difficulty'].every((k) => q[k] === undefined || typeof q[k] !== 'object' || q[k] === null);

export function loadCustomQuestions() {
  try {
    const raw = localStorage.getItem(CUSTOM_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter(usable) : [];
  } catch {
    return [];
  }
}

export function saveCustomQuestions(list) {
  try {
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

// Saves a backup file and returns a message for the user.
export async function exportProgressJson(state) {
  const { customQuestions, ...rest } = state;
  const text = JSON.stringify(rest, null, 2);
  const now = new Date();
  const name = `hse10k-progress-backup-${now.toISOString().slice(0, 10)}.json`;
  if (isNative) return exportOnPhone(name.replace('.json', `-${now.getTime()}.json`), text);
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
  return 'Progress backup downloaded.';
}

// Browser downloads do not work inside an Android app. Save to the phone's Documents folder,
// which stays when the app is removed, then offer to send a copy elsewhere (Drive, WhatsApp, email).
async function exportOnPhone(name, text) {
  const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
  const { Share } = await import('@capacitor/share');
  let inDocuments = false;
  try {
    await Filesystem.writeFile({ path: name, data: text, directory: Directory.Documents, encoding: Encoding.UTF8 });
    inDocuments = true;
  } catch { /* some phones refuse; the share step below still works */ }
  const { uri } = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
  try {
    await Share.share({ title: 'HSE 10K progress backup', files: [uri], dialogTitle: 'Send a copy of your backup' });
  } catch (e) {
    // Closing the share screen is not a failure when the file is already in Documents
    if (!inDocuments) throw e;
  }
  return inDocuments ? `Backup saved in Documents: ${name}` : 'Backup shared.';
}

// Restores a backup made with exportProgressJson. Returns the merged state or null.
export function parseProgressBackup(text) {
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || !parsed.attempts) return null;
    return merge(parsed);
  } catch {
    return null;
  }
}
