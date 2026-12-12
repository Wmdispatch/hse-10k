import { createClient } from '@supabase/supabase-js';
import { SITE_URL, SUPABASE_ANON_KEY, SUPABASE_URL } from '../config.js';

export const syncConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

let client = null;
export function getClient() {
  if (!syncConfigured) return null;
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'hse10k_auth' }
    });
  }
  return client;
}

// The part of the app state that is shared between devices
export function syncPayload(state) {
  return {
    attempts: state.attempts || {},
    bookmarkLog: withBookmarkLog(state),
    history: state.history || [],
    user: { name: state.user?.name, dailyTarget: state.user?.dailyTarget },
    practiceSize: state.practiceSize,
    examSize: state.examSize
  };
}

const t = (x) => (x ? Date.parse(x) || 0 : 0);

// Combine two copies of progress. For each question the most recent answer wins,
// saved/unsaved follows the most recent change, and session history is joined.
// Saved questions from before sync existed have no change log; give them one (oldest date)
// so they are kept instead of being dropped by the merge.
const EPOCH = '1970-01-01T00:00:00.000Z';
function withBookmarkLog(state) {
  const log = { ...(state?.bookmarkLog || {}) };
  (state?.bookmarks || []).forEach((id) => {
    if (!log[id]) log[id] = { saved: true, t: EPOCH };
  });
  return log;
}

export function mergeProgress(local, remote) {
  if (!remote) {
    const bookmarkLog = withBookmarkLog(local);
    return { ...local, bookmarkLog, bookmarks: Object.entries(bookmarkLog).filter(([, b]) => b.saved).map(([id]) => id) };
  }
  const attempts = { ...(remote.attempts || {}) };
  Object.entries(local.attempts || {}).forEach(([id, a]) => {
    if (!attempts[id] || t(a.timestamp) >= t(attempts[id].timestamp)) attempts[id] = a;
  });

  const bookmarkLog = withBookmarkLog(remote);
  Object.entries(withBookmarkLog(local)).forEach(([id, b]) => {
    if (!bookmarkLog[id] || t(b.t) >= t(bookmarkLog[id].t)) bookmarkLog[id] = b;
  });
  const bookmarks = Object.entries(bookmarkLog).filter(([, b]) => b.saved).map(([id]) => id);

  const seen = new Map();
  [...(local.history || []), ...(remote.history || [])].forEach((h) => {
    const key = `${h.id}|${h.ts || h.date}`;
    if (!seen.has(key)) seen.set(key, h);
  });
  const history = [...seen.values()].sort((a, b) => t(b.ts) - t(a.ts)).slice(0, 100);

  const user = { ...local.user };
  if (remote.user?.name && (!local.user?.name || local.user.name === 'HSE Candidate')) user.name = remote.user.name;

  return { ...local, attempts, bookmarkLog, bookmarks, history, user };
}

export async function pullProgress(userId) {
  const { data, error } = await getClient().from('progress').select('data').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data ? data.data : null;
}

export async function pushProgress(userId, payload) {
  const { error } = await getClient().from('progress').upsert({ user_id: userId, data: payload, updated_at: new Date().toISOString() });
  if (error) throw error;
}

export async function signIn(email, password) {
  const { data, error } = await getClient().auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data.session;
}

export async function signUp(email, password) {
  const { data, error } = await getClient().auth.signUp({ email, password, options: { emailRedirectTo: SITE_URL } });
  if (error) throw error;
  return data;
}

export async function sendReset(email) {
  const { error } = await getClient().auth.resetPasswordForEmail(email, { redirectTo: SITE_URL });
  if (error) throw error;
}

export async function setNewPassword(password) {
  const { error } = await getClient().auth.updateUser({ password });
  if (error) throw error;
}

export async function signOut() {
  await getClient().auth.signOut();
}

// Plain-language messages for the errors people actually see
export function friendlyError(e) {
  const m = String(e?.message || e || '');
  if (/invalid login/i.test(m)) return 'Email or password is wrong.';
  if (/not confirmed/i.test(m)) return 'Confirm your email first: open the link Supabase sent you, then sign in.';
  if (/already registered|already exists/i.test(m)) return 'This email already has an account. Sign in instead.';
  if (/password should be|at least 6/i.test(m)) return 'Password must be at least 6 characters.';
  if (/rate limit|too many/i.test(m)) return 'Too many attempts. Wait a few minutes and try again.';
  if (/fetch|network|failed to fetch/i.test(m)) return 'No connection. Your progress is safe on this device and will sync later.';
  return m || 'Something went wrong.';
}
