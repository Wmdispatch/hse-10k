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

export function exportProgressJson(state) {
  const { customQuestions, ...rest } = state;
  const blob = new Blob([JSON.stringify(rest, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `hse10k-progress-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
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
