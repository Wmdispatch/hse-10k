import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, AlertTriangle, Award, BookOpen, Bookmark, Check, CheckCircle2,
  ChevronLeft, ChevronRight, Clock3, Database, Download, FileText, Flame, HelpCircle,
  Cloud, CloudOff, Home, Layers, Library, Menu, Moon, Play, RefreshCw, Search, Settings,
  Sun, Target, Trophy, Upload, User, X
} from 'lucide-react';
import batchesData from './data/batches.json';
import { checkForNewBank, loadBank } from './services/bankService.js';
import { isNative } from './services/platform.js';
import { checkForAppUpdate, confirmCopyWorks, openAppUpdate } from './services/updateService.js';
import {
  exportProgressJson, loadCustomQuestions, loadState, parseProgressBackup,
  saveCustomQuestions, saveState
} from './services/storageService.js';
import {
  friendlyError, getClient, mergeProgress, pullProgress, pushProgress, sendReset, setNewPassword,
  signIn, signOut, signUp, syncConfigured, syncPayload
} from './services/syncService.js';

const BASE = import.meta.env.BASE_URL || './';
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Main Dashboard', icon: Home, group: 'LEARNING' },
  { id: 'bank', label: 'Question Bank & Topics', icon: Database, group: 'LEARNING' },
  { id: 'exam', label: 'Practice & Exam Mode', icon: Clock3, group: 'LEARNING' },
  { id: 'manage', label: 'Saved & Mistakes', icon: Bookmark, group: 'LEARNING' },
  { id: 'master', label: 'Master Series Reader', icon: BookOpen, group: 'RESOURCES' },
  { id: 'library', label: 'Source Documents', icon: Library, group: 'RESOURCES' },
  { id: 'analytics', label: 'Analytics & Weak Areas', icon: Activity, group: 'INSIGHTS' },
  { id: 'achievements', label: 'Achievements & Streaks', icon: Award, group: 'INSIGHTS' },
  { id: 'settings', label: 'Profile, Backup & Settings', icon: Settings, group: 'ACCOUNT' }
];

const ACCENTS = ['olive', 'gold', 'burgundy'];

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const dayKey = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

function studyStats(attempts) {
  const days = new Set();
  let today = 0;
  const todayKey = dayKey(Date.now());
  Object.values(attempts || {}).forEach((a) => {
    if (!a.timestamp) return;
    const k = dayKey(a.timestamp);
    days.add(k);
    if (k === todayKey) today += 1;
  });
  let streak = 0;
  const cursor = new Date();
  if (!days.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (days.has(dayKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return { today, streak };
}

export default function App() {
  const [state, setState] = useState(() => loadState());
  const [customQuestions, setCustomQuestions] = useState(() => loadCustomQuestions());
  const [bank, setBank] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [page, setPage] = useState('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [toast, setToast] = useState('');
  const saveWarned = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;

  // Sync account
  const [account, setAccount] = useState(null); // { id, email }
  const [syncInfo, setSyncInfo] = useState({ status: 'off', last: null, error: '' });
  const [recoveryMode, setRecoveryMode] = useState(false);
  const lastPushed = useRef('');
  const syncing = useRef(false);

  const [sessionMode, setSessionMode] = useState('practice');
  const [sessionQuestions, setSessionQuestions] = useState([]);
  const [qIdx, setQIdx] = useState(0);
  const [sessionAnswers, setSessionAnswers] = useState({});
  const [flagged, setFlagged] = useState([]);
  const [secondsLeft, setSecondsLeft] = useState(3600);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [lastResult, setLastResult] = useState(null);

  const notify = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3200);
  };

  // Tell the user once when a new version has been loaded
  useEffect(() => {
    try {
      const seen = localStorage.getItem('hse10k_seen_version');
      if (seen && seen !== APP_VERSION) setTimeout(() => notify(`App updated to version ${APP_VERSION}.`), 1200);
      localStorage.setItem('hse10k_seen_version', APP_VERSION);
    } catch { /* storage blocked */ }
  }, []);

  // Load the verified question bank. The Android app carries it inside the APK, so this needs no internet there.
  const bankVersion = useRef(0);
  useEffect(() => {
    loadBank(BASE)
      .then(({ version, questions }) => {
        bankVersion.current = version;
        setBank(questions);
      })
      .catch(() => setLoadError(isNative
        ? 'The question bank could not be opened. Close the app and open it again.'
        : 'The question bank could not be loaded. Check your connection and reload once; after that it works offline.'));
  }, []);

  // Android app only: when there is internet, look for a newer question bank on the website and keep it on the phone.
  const bankLoaded = !!bank;
  const [appUpdate, setAppUpdate] = useState(''); // '', 'checking' or a status from checkForAppUpdate
  const [updateLater, setUpdateLater] = useState(false);
  const checkingApp = useRef(false);
  const lookForAppUpdate = async () => {
    if (checkingApp.current) return;
    checkingApp.current = true;
    setAppUpdate((s) => (s === 'ready' ? s : 'checking'));
    const status = await checkForAppUpdate();
    // An update that is already on the phone stays ready when the internet goes away
    setAppUpdate((s) => (s === 'ready' && status === 'offline' ? s : status));
    checkingApp.current = false;
  };
  useEffect(() => {
    if (!isNative || !bankLoaded) return;
    confirmCopyWorks().then((wentBack) => {
      if (wentBack) notify('The last update did not open properly, so the app went back to the version that works.');
    });
  }, [bankLoaded]);
  useEffect(() => {
    if (!isNative || !bankLoaded) return undefined;
    let busy = false;
    const look = async () => {
      if (busy || document.visibilityState !== 'visible') return;
      busy = true;
      try {
        const next = await checkForNewBank(bankVersion.current);
        if (next) {
          bankVersion.current = next.version;
          setBank(next.questions);
          notify(`Question bank updated: ${next.questions.length.toLocaleString()} questions.`);
        }
        await lookForAppUpdate();
      } finally {
        busy = false;
      }
    };
    look();
    window.addEventListener('online', look);
    document.addEventListener('visibilitychange', look);
    return () => {
      window.removeEventListener('online', look);
      document.removeEventListener('visibilitychange', look);
    };
  }, [bankLoaded]);

  useEffect(() => {
    const ok = saveState(state);
    if (!ok && !saveWarned.current) {
      saveWarned.current = true;
      notify('Progress could not be saved on this device. Export a backup from Settings.');
    }
    if (ok) saveWarned.current = false;
  }, [state]);

  useEffect(() => {
    if (!saveCustomQuestions(customQuestions)) notify('Imported questions are too large to keep on this device.');
  }, [customQuestions]);

  // Pull from the cloud, merge with this device, push the result back
  const syncNow = async (acc = account) => {
    if (!acc || syncing.current || !navigator.onLine) return;
    syncing.current = true;
    setSyncInfo((s) => ({ ...s, status: 'syncing', error: '' }));
    try {
      const remote = await pullProgress(acc.id);
      const merged = mergeProgress(stateRef.current, remote);
      const payload = syncPayload(merged);
      await pushProgress(acc.id, payload);
      lastPushed.current = JSON.stringify(payload);
      // Merge into the latest state so answers given while syncing are kept (they upload on the next pass)
      setState((prev) => mergeProgress(prev, remote));
      setSyncInfo({ status: 'ok', last: new Date(), error: '' });
    } catch (e) {
      setSyncInfo((s) => ({ ...s, status: 'error', error: friendlyError(e) }));
    } finally {
      syncing.current = false;
    }
  };

  useEffect(() => {
    const c = getClient();
    if (!c) return;
    c.auth.getSession().then(({ data }) => {
      const u = data.session?.user;
      if (u) {
        const acc = { id: u.id, email: u.email };
        setAccount(acc);
        syncNow(acc);
      }
    });
    const { data: sub } = c.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setRecoveryMode(true);
        setPage('settings');
      }
      if (event === 'SIGNED_OUT') {
        setAccount(null);
        setSyncInfo({ status: 'off', last: null, error: '' });
      }
      if (event === 'SIGNED_IN' && session?.user) {
        setAccount((prev) => prev || { id: session.user.id, email: session.user.email });
      }
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  // Sync again when the app comes back online or back to the front
  useEffect(() => {
    if (!account) return;
    const again = () => { if (document.visibilityState === 'visible') syncNow(); };
    window.addEventListener('online', again);
    document.addEventListener('visibilitychange', again);
    return () => {
      window.removeEventListener('online', again);
      document.removeEventListener('visibilitychange', again);
    };
  }, [account]);

  // Upload local changes a few seconds after they happen. Always read the cloud first and merge,
  // so answers from the other device are never overwritten.
  useEffect(() => {
    if (!account) return;
    const payload = JSON.stringify(syncPayload(state));
    if (payload === lastPushed.current) return;
    const timer = setTimeout(() => { syncNow(account); }, 4000);
    return () => clearTimeout(timer);
  }, [state, account]);

  const accountActions = {
    signIn: async (email, password) => {
      const session = await signIn(email, password);
      const acc = { id: session.user.id, email: session.user.email };
      setAccount(acc);
      await syncNow(acc);
      notify('Signed in. Progress is now synced.');
    },
    signUp: async (email, password) => {
      const res = await signUp(email, password);
      if (res.session) {
        const acc = { id: res.session.user.id, email: res.session.user.email };
        setAccount(acc);
        await syncNow(acc);
        return 'Account created and signed in.';
      }
      return 'Account created. Open the confirmation email, tap the link, then sign in here.';
    },
    reset: async (email) => {
      await sendReset(email);
      return 'Reset email sent. Open the link in it to choose a new password.';
    },
    newPassword: async (password) => {
      await setNewPassword(password);
      setRecoveryMode(false);
      notify('Password changed.');
    },
    signOut: async () => {
      await signOut();
      setAccount(null);
      notify('Signed out. Progress stays on this device.');
    },
    syncNow: () => syncNow()
  };

  useEffect(() => {
    if (page !== 'quiz' || sessionMode !== 'exam') return;
    if (secondsLeft <= 0) {
      finalizeSession();
      return;
    }
    const t = setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [page, sessionMode, secondsLeft]);

  const allQuestions = useMemo(() => [...(bank || []), ...customQuestions], [bank, customQuestions]);

  const topics = useMemo(() => {
    const map = new Map();
    allQuestions.forEach((q) => {
      const t = map.get(q.topic) || { name: q.topic, count: 0, sources: new Set() };
      t.count += 1;
      t.sources.add(q.source_abbr);
      map.set(q.topic, t);
    });
    return [...map.values()]
      .sort((a, b) => b.count - a.count)
      .map((t, i) => ({ name: t.name, count: t.count, doc: t.sources.size > 3 ? `${t.sources.size} documents` : [...t.sources].join(', '), accent: ACCENTS[i % 3] }));
  }, [allQuestions]);

  const sources = useMemo(() => {
    const map = new Map();
    allQuestions.forEach((q) => {
      const s = map.get(q.source_abbr) || { abbr: q.source_abbr, title: q.source_document_title, count: 0, category: q.category };
      s.count += 1;
      map.set(q.source_abbr, s);
    });
    return [...map.values()].sort((a, b) => b.count - a.count);
  }, [allQuestions]);

  const allBatches = useMemo(() => [...(state.customBatches || []), ...batchesData], [state.customBatches]);

  const navigate = (nextPage) => {
    setPage(nextPage);
    setMobileNavOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const attemptEntries = Object.entries(state.attempts || {});
  const totalAttempted = attemptEntries.length;
  const totalCorrect = attemptEntries.filter(([, a]) => a.correct).length;
  const accuracy = totalAttempted ? Math.round((totalCorrect / totalAttempted) * 100) : 0;
  // Answers to questions later removed from the bank stay in the saved progress, but can't be reviewed again
  const knownIds = useMemo(() => new Set(allQuestions.map((q) => q.id)), [allQuestions]);
  const incorrectIds = attemptEntries.filter(([id, a]) => !a.correct && knownIds.has(id)).map(([id]) => id);
  const bankSize = allQuestions.length || 1;
  const masterPct = Math.min(100, Math.round((totalAttempted / bankSize) * 100));
  const { today: todayCount, streak: streakDays } = studyStats(state.attempts);
  const dailyPct = Math.min(100, Math.round((todayCount / (state.user.dailyTarget || 50)) * 100));

  // size: how many questions in the session (shuffled). Practice and exam draw at random.
  const startSession = (mode = 'practice', filterTopic = 'All', customPool = null, size = null) => {
    let pool = customPool || allQuestions;
    if (!customPool && filterTopic && filterTopic !== 'All') {
      pool = pool.filter((q) => q.topic === filterTopic || q.source_abbr === filterTopic);
    }
    if (!pool.length) {
      notify('No questions available in this selection yet.');
      return;
    }
    const wanted = size || (mode === 'exam' ? state.examSize || 50 : mode === 'revision' ? 50 : state.practiceSize || 20);
    // Prefer questions not yet answered, then the rest
    const fresh = shuffle(pool.filter((q) => !state.attempts[q.id]));
    const seen = shuffle(pool.filter((q) => state.attempts[q.id]));
    const picked = (mode === 'revision' ? shuffle(pool) : [...fresh, ...seen]).slice(0, wanted);
    setSessionMode(mode);
    setSessionQuestions(picked);
    setQIdx(0);
    setSessionAnswers({});
    setFlagged([]);
    setSecondsLeft(mode === 'exam' ? Math.max(300, picked.length * 72) : 0);
    setShowSubmitModal(false);
    navigate('quiz');
  };

  const selectAnswer = (question, optionIndex) => {
    if (sessionMode !== 'exam' && sessionAnswers[question.id] !== undefined) return;
    setSessionAnswers((prev) => ({ ...prev, [question.id]: optionIndex }));
    const isCorrect = optionIndex === question.correct_option_index;
    setState((prev) => ({
      ...prev,
      attempts: {
        ...prev.attempts,
        [question.id]: { selected: optionIndex, correct: isCorrect, timestamp: new Date().toISOString() }
      }
    }));
  };

  const finalizeSession = () => {
    const total = sessionQuestions.length;
    let correctCount = 0;
    sessionQuestions.forEach((q) => {
      if (sessionAnswers[q.id] === q.correct_option_index) correctCount += 1;
    });
    const pct = total ? Math.round((correctCount / total) * 100) : 0;
    const summary = {
      id: `S-${Date.now().toString().slice(-5)}`,
      date: new Date().toLocaleDateString(),
      mode: sessionMode,
      total,
      correct: correctCount,
      incorrect: total - correctCount,
      scorePct: pct,
      questions: sessionQuestions,
      answers: sessionAnswers
    };
    setLastResult(summary);
    setShowSubmitModal(false);
    setState((prev) => ({
      ...prev,
      history: [{ id: summary.id, date: summary.date, ts: new Date().toISOString(), mode: summary.mode, total, correct: correctCount, scorePct: pct }, ...(prev.history || [])].slice(0, 100)
    }));
    navigate('results');
  };

  const toggleBookmark = (qId) => {
    setState((prev) => {
      const exists = prev.bookmarks.includes(qId);
      return {
        ...prev,
        bookmarks: exists ? prev.bookmarks.filter((id) => id !== qId) : [...prev.bookmarks, qId],
        bookmarkLog: { ...(prev.bookmarkLog || {}), [qId]: { saved: !exists, t: new Date().toISOString() } }
      };
    });
  };

  const handleImportBatchJson = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const incoming = Array.isArray(parsed) ? parsed : parsed.questions;
        if (!Array.isArray(incoming) || !incoming.length) {
          notify('Invalid JSON: expected a list of MCQ records.');
          return;
        }
        const existingIds = new Set(allQuestions.map((q) => q.id));
        const isText = (v) => typeof v === 'string' && v.trim() !== '';
        const valid = (q) => q && typeof q === 'object' && isText(q.id) && isText(q.question) &&
          Array.isArray(q.options) && q.options.length === 4 && q.options.every(isText) &&
          Number.isInteger(q.correct_option_index) && q.correct_option_index >= 0 && q.correct_option_index < 4;
        const txt = (v) => (v === undefined || v === null ? '' : typeof v === 'object' ? '' : String(v));
        const uniqueNew = incoming.filter((q) => valid(q) && !existingIds.has(q.id))
          .map((q) => ({
            id: q.id, question: q.question, options: q.options, correct_option_index: q.correct_option_index,
            topic: isText(q.topic) ? q.topic : 'Imported', source_topic: txt(q.source_topic), subtopic: txt(q.subtopic),
            difficulty: ['Basic', 'Intermediate', 'Advanced'].includes(q.difficulty) ? q.difficulty : 'Intermediate',
            explanation: txt(q.explanation), notes: txt(q.notes), source_abbr: txt(q.source_abbr) || 'Imported',
            source_document_title: txt(q.source_document_title), section: txt(q.section), page: txt(q.page),
            pdf_page: txt(q.pdf_page), source_quote: txt(q.source_quote), category: txt(q.category),
            review_status: 'imported'
          }));
        const skipped = incoming.length - uniqueNew.length;
        const batchName = file.name.replace(/\.json$/i, '');
        setCustomQuestions((prev) => [...prev, ...uniqueNew]);
        setState((prev) => ({
          ...prev,
          customBatches: [
            ...(prev.customBatches || []),
            {
              batchId: `IMP-${Date.now().toString().slice(-4)}`,
              name: batchName,
              sourceDoc: uniqueNew[0]?.source_document_title || 'Imported JSON batch',
              idRange: `${uniqueNew[0]?.id || 'N/A'} (${uniqueNew.length} Qs)`,
              targetCount: uniqueNew.length,
              loadedCount: uniqueNew.length,
              status: 'imported',
              updated: new Date().toLocaleDateString()
            }
          ]
        }));
        notify(`Imported ${uniqueNew.length} questions (${skipped} skipped as duplicate or incomplete).`);
      } catch {
        notify('Could not read this JSON file. Check its format.');
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  const handleRestoreBackup = (file) => {
    const reader = new FileReader();
    reader.onload = () => {
      const restored = parseProgressBackup(String(reader.result));
      if (!restored) {
        notify('This file is not an HSE 10K progress backup.');
        return;
      }
      setState(restored);
      notify(`Backup restored: ${Object.keys(restored.attempts).length} answered questions.`);
    };
    reader.readAsText(file);
  };

  const pageLabel =
    page === 'quiz' ? (sessionMode === 'exam' ? 'Timed Examination' : sessionMode === 'revision' ? 'Revision Session' : 'Practice Session') :
    page === 'results' ? 'Session Results' :
    NAV_ITEMS.find((n) => n.id === page)?.label || 'Main Dashboard';

  const ready = !!bank;

  return (
    <div className={`app ${state.dark ? 'theme-dark' : 'theme-light'}`}>
      <aside className={`sidebar ${mobileNavOpen ? 'open' : ''}`}>
        <div className="brand">
          <div className="brand-mark">
            <img src="./assets/shield-3d.jpg" alt="HSE 10K" />
          </div>
          <div>
            <b>HSE <span>10K</span></b>
            <small>HSE STUDY PLATFORM</small>
          </div>
          <button className="icon-btn close-menu" onClick={() => setMobileNavOpen(false)} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>

        <div className="workspace-pill">
          <div className="workspace-badge">10K</div>
          <div>
            <b>Verified Question Bank</b>
            <small>{ready ? `${allQuestions.length.toLocaleString()} questions | ${sources.length} sources` : 'Loading...'}</small>
          </div>
        </div>

        {['LEARNING', 'RESOURCES', 'INSIGHTS', 'ACCOUNT'].map((grp) => (
          <div className="nav-group" key={grp}>
            <p>{grp}</p>
            {NAV_ITEMS.filter((item) => item.group === grp).map((item) => {
              const Icon = item.icon;
              return (
                <button key={item.id} className={`nav-link ${page === item.id ? 'active' : ''}`} onClick={() => navigate(item.id)}>
                  <Icon size={17} />
                  <span>{item.label}</span>
                  {item.id === 'manage' && incorrectIds.length > 0 && <i className="nav-count">{incorrectIds.length}</i>}
                </button>
              );
            })}
          </div>
        ))}

        <div className="sidebar-bottom">
          <div className="streak-mini">
            <div className="streak-icon"><Flame size={18} /></div>
            <div>
              <b>{streakDays}-Day Study Streak</b>
              <small>Today: {todayCount} / {state.user.dailyTarget} questions</small>
            </div>
          </div>
          <div className="user-mini">
            <div className="avatar">{state.user.name.slice(0, 2).toUpperCase()}</div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <b style={{ fontSize: 12, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{state.user.name}</b>
              <small style={{ fontSize: 10, color: 'var(--muted)' }}>{state.user.role}</small>
            </div>
            <button className="icon-btn" title={account ? `Synced as ${account.email}` : 'Sync is off'} onClick={() => navigate('settings')}>
              {account ? <Cloud size={15} /> : <CloudOff size={15} />}
            </button>
          </div>
        </div>
      </aside>

      {mobileNavOpen && <div className="scrim" onClick={() => setMobileNavOpen(false)} />}

      <main className="main">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-btn mobile-menu" onClick={() => setMobileNavOpen(true)} aria-label="Open menu">
              <Menu size={19} />
            </button>
            <div className="breadcrumb">
              <span className="crumb-root">HSE 10K <ChevronRight size={14} /></span> <b>{pageLabel}</b>
            </div>
          </div>
          <div className="top-actions">
            <button className="icon-btn" onClick={() => setState((prev) => ({ ...prev, dark: !prev.dark }))} title="Switch dark or light theme">
              {state.dark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
          </div>
        </header>

        <div className="content">
          {!ready && (
            <section className="panel" style={{ textAlign: 'center', padding: 40 }}>
              {loadError ? (
                <>
                  <h3>Question bank not loaded</h3>
                  <p style={{ color: 'var(--muted)' }}>{loadError}</p>
                  <button className="btn btn-burgundy" onClick={() => window.location.reload()}>Reload</button>
                </>
              ) : (
                <>
                  <h3>Loading the verified question bank...</h3>
                  <p style={{ color: 'var(--muted)' }}>{isNative ? 'This takes a moment.' : 'First load only. After this the app works offline.'}</p>
                </>
              )}
            </section>
          )}

          {ready && page === 'dashboard' && (
            <DashboardScreen
              state={state} totalAttempted={totalAttempted} accuracy={accuracy} masterPct={masterPct}
              dailyPct={dailyPct} todayCount={todayCount} streakDays={streakDays} allQuestions={allQuestions}
              topics={topics} sources={sources} navigate={navigate} startSession={startSession}
            />
          )}

          {ready && page === 'bank' && (
            <QuestionBankScreen allQuestions={allQuestions} allBatches={allBatches} topics={topics} startSession={startSession} onImportBatch={handleImportBatchJson} />
          )}

          {ready && page === 'exam' && (
            <ExamHubScreen allQuestions={allQuestions} topics={topics} state={state} setState={setState} startSession={startSession} />
          )}

          {ready && page === 'quiz' && (
            <QuizSessionScreen
              mode={sessionMode} questions={sessionQuestions} qIdx={qIdx} setQIdx={setQIdx} answers={sessionAnswers}
              selectAnswer={selectAnswer} bookmarks={state.bookmarks} toggleBookmark={toggleBookmark} flagged={flagged}
              setFlagged={setFlagged} secondsLeft={secondsLeft} onRequestSubmit={() => setShowSubmitModal(true)} onExit={() => navigate('dashboard')}
            />
          )}

          {ready && page === 'results' && <ResultsScreen result={lastResult} navigate={navigate} startSession={startSession} />}

          {ready && page === 'manage' && (
            <LearningManagementScreen allQuestions={allQuestions} state={state} incorrectIds={incorrectIds} toggleBookmark={toggleBookmark} startSession={startSession} />
          )}

          {page === 'master' && <MasterSeriesScreen />}

          {ready && page === 'library' && <SourceLibraryScreen sources={sources} startSession={startSession} />}

          {ready && page === 'analytics' && (
            <AnalyticsScreen allQuestions={allQuestions} topics={topics} state={state} accuracy={accuracy} totalAttempted={totalAttempted} startSession={startSession} />
          )}

          {ready && page === 'achievements' && (
            <AchievementsScreen totalAttempted={totalAttempted} accuracy={accuracy} streakDays={streakDays} bankSize={allQuestions.length} />
          )}

          {page === 'settings' && (
            <SettingsScreen
              state={state} setState={setState} notify={notify}
              onExport={async () => {
                try {
                  notify(await exportProgressJson(state));
                } catch {
                  notify('The backup could not be saved. Try again.');
                }
              }}
              onRestore={handleRestoreBackup}
              account={account} syncInfo={syncInfo} actions={accountActions} recoveryMode={recoveryMode}
              appUpdate={appUpdate} onCheckUpdate={lookForAppUpdate}
            />
          )}
        </div>
      </main>

      <nav className="mobile-bottom-nav" aria-label="Mobile Navigation">
        {[
          { id: 'dashboard', label: 'Home', icon: Home },
          { id: 'bank', label: 'Topics', icon: Database },
          { id: 'exam', label: 'Exam', icon: Play },
          { id: 'master', label: 'Master', icon: BookOpen },
          { id: 'manage', label: 'Saved', icon: Bookmark }
        ].map((tab) => {
          const Icon = tab.icon;
          const active = page === tab.id || (tab.id === 'exam' && (page === 'quiz' || page === 'results'));
          return (
            <button key={tab.id} className={`mob-tab ${active ? 'active' : ''}`} onClick={() => navigate(tab.id)}>
              <Icon size={18} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {showSubmitModal && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div className="eyebrow">CONFIRM SUBMISSION</div>
            <h3 style={{ margin: '0 0 10px', fontSize: 20 }}>Submit now?</h3>
            <p style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.6, margin: '0 0 18px' }}>
              You have answered <b>{Object.keys(sessionAnswers).length}</b> of <b>{sessionQuestions.length}</b> questions
              {flagged.length ? ` and flagged ${flagged.length} for review` : ''}.
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button className="btn btn-outline" onClick={() => setShowSubmitModal(false)}>Keep going</button>
              <button className="btn btn-burgundy" onClick={finalizeSession}>Submit and see results</button>
            </div>
          </div>
        </div>
      )}

      {appUpdate === 'ready' && !updateLater && !toast && page !== 'quiz' && (
        <div className="toast update-bar" role="status">
          <Download size={16} />
          <span>An app update is ready.</span>
          <button className="btn btn-gold btn-small" onClick={openAppUpdate}>Update now</button>
          <button className="btn btn-outline btn-small" onClick={() => setUpdateLater(true)}>Later</button>
        </div>
      )}

      {toast && (
        <div className="toast">
          <Check size={16} />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}

/* ==================== GROUP A: AUTHENTICATION ==================== */
/* ==================== GROUP B: MAIN DASHBOARD ==================== */
function DashboardScreen({ state, totalAttempted, accuracy, masterPct, dailyPct, todayCount, streakDays, allQuestions, topics, sources, navigate, startSession }) {
  const weakest = useMemo(() => {
    const stats = topics.map((t) => {
      const qs = allQuestions.filter((q) => q.topic === t.name && state.attempts[q.id]);
      const ok = qs.filter((q) => state.attempts[q.id].correct).length;
      return { name: t.name, done: qs.length, pct: qs.length ? Math.round((ok / qs.length) * 100) : null };
    }).filter((t) => t.done >= 5);
    return stats.sort((a, b) => a.pct - b.pct)[0] || null;
  }, [topics, allQuestions, state.attempts]);

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">HSE STUDY PLATFORM</div>
          <h1>Welcome back, {state.user.name}</h1>
          <p>{allQuestions.length.toLocaleString()} verified questions from {sources.length} source documents, each with its source quote and page.</p>
        </div>
        <button className="btn btn-gold" onClick={() => startSession('practice', 'All')}>
          <Play size={15} /> Quick Practice ({state.practiceSize || 20})
        </button>
      </div>

      <div className="hero-photo" style={{ backgroundImage: "url('./assets/hero-refinery.jpg')" }}>
        <div className="hero-content">
          <div className="eyebrow" style={{ color: '#e2cb8b' }}>YOUR PROGRESS</div>
          <h2>Work through <span>{allQuestions.length.toLocaleString()} questions</span></h2>
          <p>Every question shows the source document, section and page it comes from.</p>
          <div className="hero-actions">
            <button className="btn btn-burgundy" onClick={() => startSession('practice', 'All')}>
              Continue Studying <ChevronRight size={16} />
            </button>
            <button className="btn btn-outline" style={{ background: 'rgba(25,27,21,0.72)', color: '#fff' }} onClick={() => navigate('exam')}>
              Timed Exam
            </button>
          </div>
        </div>

        <div className="hero-ring-card">
          <div className="progress-ring" style={{ background: `conic-gradient(var(--olive2) 0 ${Math.max(2, masterPct)}%, rgba(255,255,255,0.12) ${Math.max(2, masterPct)}% 100%)` }}>
            <div>
              <b>{masterPct}%</b>
              <small>BANK</small>
            </div>
          </div>
          <div>
            <small style={{ color: '#c9c8b8', fontSize: 11, display: 'block' }}>Questions answered</small>
            <b style={{ font: '800 18px Manrope, sans-serif', display: 'block', margin: '3px 0' }}>
              {totalAttempted.toLocaleString()} / {allQuestions.length.toLocaleString()}
            </b>
          </div>
        </div>
      </div>

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-icon"><BookOpen size={20} /></div>
          <div className="stat-copy"><small>Answered</small><b>{totalAttempted}</b><span>Unique questions</span></div>
        </div>
        <div className="stat-card">
          <div className="stat-icon burgundy"><Target size={20} /></div>
          <div className="stat-copy"><small>Accuracy</small><b>{accuracy}%</b><span>Latest answer per question</span></div>
        </div>
        <div className="stat-card">
          <div className="stat-icon gold"><Flame size={20} /></div>
          <div className="stat-copy"><small>Study Streak</small><b>{streakDays} {streakDays === 1 ? 'Day' : 'Days'}</b><span>Days in a row with answers</span></div>
        </div>
        <div className="stat-card">
          <div className="stat-icon"><Library size={20} /></div>
          <div className="stat-copy"><small>Topics</small><b>{topics.length}</b><span>{sources.length} source documents</span></div>
        </div>
      </div>

      <div className="grid-2">
        <section className="panel">
          <div className="panel-head">
            <div>
              <div className="eyebrow">{weakest ? 'WEAKEST TOPIC SO FAR' : 'START HERE'}</div>
              <h3>{weakest ? weakest.name : 'Pick a topic or start a mixed practice'}</h3>
            </div>
            {weakest && <span className="tag burgundy">{weakest.pct}% correct</span>}
          </div>
          <p style={{ color: 'var(--muted)', fontSize: 12.5, margin: '0 0 12px', lineHeight: 1.6 }}>
            {weakest
              ? `Based on ${weakest.done} answered questions in this topic. A focused set here raises your score fastest.`
              : 'Answer at least 5 questions in a topic and your weakest area will show here.'}
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
            <button className="btn btn-outline btn-small" onClick={() => navigate('bank')}>Browse topics</button>
            <button className="btn btn-burgundy btn-small" onClick={() => startSession('practice', weakest ? weakest.name : 'All')}>
              <Play size={13} /> {weakest ? 'Practice this topic' : 'Start mixed practice'}
            </button>
          </div>
        </section>

        <section className="panel" style={{ textAlign: 'center' }}>
          <div className="panel-head" style={{ textAlign: 'left' }}>
            <div>
              <div className="eyebrow">DAILY STUDY TARGET</div>
              <h3>Today's Goal</h3>
            </div>
            <span className="tag olive">{todayCount} / {state.user.dailyTarget}</span>
          </div>
          <div className="progress-ring" style={{ margin: '6px auto 12px', background: `conic-gradient(var(--olive) 0 ${Math.max(2, dailyPct)}%, var(--panel2) ${Math.max(2, dailyPct)}% 100%)` }}>
            <div><b>{dailyPct}%</b><small>TODAY</small></div>
          </div>
          <p style={{ fontSize: 12, color: 'var(--muted)', margin: 0 }}>
            {todayCount >= state.user.dailyTarget ? 'Target reached for today.' : `${state.user.dailyTarget - todayCount} more questions to reach today's target.`}
          </p>
        </section>
      </div>

      <div className="eyebrow" style={{ marginBottom: 10 }}>QUICK ACCESS</div>
      <div className="grid-4">
        <button className="quick-card" onClick={() => navigate('bank')}>
          <div className="stat-icon"><Database size={19} /></div>
          <div><b>Topics</b><small>{topics.length} study topics</small></div>
        </button>
        <button className="quick-card" onClick={() => navigate('manage')}>
          <div className="stat-icon burgundy"><Bookmark size={19} /></div>
          <div><b>Saved &amp; Mistakes</b><small>Revision &amp; history</small></div>
        </button>
        <button className="quick-card" onClick={() => navigate('master')}>
          <div className="stat-icon gold"><FileText size={19} /></div>
          <div><b>Master Series</b><small>11 volumes, reading mode</small></div>
        </button>
        <button className="quick-card" onClick={() => navigate('analytics')}>
          <div className="stat-icon"><Activity size={19} /></div>
          <div><b>Analytics</b><small>Accuracy &amp; weak areas</small></div>
        </button>
      </div>
    </>
  );
}

/* ==================== GROUP C: QUESTION BANK & BATCH MANAGEMENT ==================== */
function QuestionBankScreen({ allQuestions, allBatches, topics, startSession, onImportBatch }) {
  const [search, setSearch] = useState('');
  const [diffFilter, setDiffFilter] = useState('All');
  const [showAll, setShowAll] = useState(false);
  const fileRef = useRef(null);

  const term = search.trim().toLowerCase();
  const filteredQuestions = useMemo(() => allQuestions.filter((q) => {
    const matchesDiff = diffFilter === 'All' || q.difficulty === diffFilter;
    const matchesSearch = !term || q.question.toLowerCase().includes(term) || q.topic.toLowerCase().includes(term) ||
      q.id.toLowerCase().includes(term) || (q.source_topic || '').toLowerCase().includes(term);
    return matchesDiff && matchesSearch;
  }), [allQuestions, diffFilter, term]);

  const [batchLimit, setBatchLimit] = useState(10);
  const shownTopics = showAll ? topics : topics.slice(0, 9);

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">QUESTION BANK</div>
          <h1>Topics &amp; Search</h1>
          <p>Pick a topic, or search and filter, then practice a random set from your selection.</p>
        </div>
        <div>
          <input ref={fileRef} type="file" accept={isNative ? undefined : '.json'} style={{ display: 'none' }} onChange={onImportBatch} />
          <button className="btn btn-outline" onClick={() => fileRef.current?.click()}>
            <Upload size={15} /> Import JSON Batch
          </button>
        </div>
      </div>

      <div className="toolbar">
        <div className="search-box">
          <Search size={16} />
          <input placeholder="Search by ID, topic or keyword..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <button className="btn btn-burgundy" onClick={() => startSession('practice', 'All', filteredQuestions)}>
          Practice Filtered ({filteredQuestions.length.toLocaleString()})
        </button>
      </div>

      <div className="filter-row">
        {['All', 'Basic', 'Intermediate', 'Advanced'].map((lvl) => (
          <button key={lvl} className={`filter-chip ${diffFilter === lvl ? 'selected' : ''}`} onClick={() => setDiffFilter(lvl)}>
            {lvl === 'All' ? 'All levels' : lvl}
          </button>
        ))}
      </div>

      <div className="eyebrow" style={{ marginBottom: 10 }}>STUDY TOPICS ({topics.length})</div>
      <div className="grid-3" style={{ marginBottom: 12 }}>
        {shownTopics.map((t) => (
          <button key={t.name} className="topic-card" onClick={() => startSession('practice', t.name)}>
            <div className={`stat-icon ${t.accent}`}><Layers size={18} /></div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <b>{t.name}</b>
              <small>{t.count} questions | {t.doc}</small>
            </div>
            <ChevronRight size={16} />
          </button>
        ))}
      </div>
      {topics.length > 9 && (
        <div style={{ textAlign: 'center', marginBottom: 22 }}>
          <button className="btn btn-outline btn-small" onClick={() => setShowAll((v) => !v)}>
            {showAll ? 'Show fewer topics' : `Show all ${topics.length} topics`}
          </button>
        </div>
      )}

      <section className="panel">
        <div className="panel-head">
          <div>
            <div className="eyebrow">VERIFIED BATCHES</div>
            <h3>Where the questions came from</h3>
          </div>
          <span className="tag olive">{allBatches.length} batches</span>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>Batch</th><th>Source Document</th><th>Question IDs</th><th>Questions</th><th>Status</th></tr>
            </thead>
            <tbody>
              {allBatches.slice(0, batchLimit).map((b) => (
                <tr key={b.batchId}>
                  <td><b>{b.batchId}</b></td>
                  <td style={{ color: 'var(--muted)' }}>{b.sourceDoc}</td>
                  <td style={{ fontFamily: 'monospace', fontSize: 11.5 }}>{b.idRange}</td>
                  <td>{b.loadedCount}</td>
                  <td>
                    <span className={`tag ${b.status === 'approved' ? 'olive' : 'gold'}`}>
                      {b.status === 'approved' ? 'Verified' : 'Imported'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {allBatches.length > batchLimit && (
          <div style={{ textAlign: 'center', paddingTop: 12 }}>
            <button className="btn btn-outline btn-small" onClick={() => setBatchLimit((l) => l + 50)}>Show more ({allBatches.length - batchLimit} left)</button>
          </div>
        )}
      </section>
    </>
  );
}

/* ==================== GROUP D: PRACTICE & TIMED EXAM HUB ==================== */
function ExamHubScreen({ allQuestions, topics, state, setState, startSession }) {
  const [topic, setTopic] = useState('All');
  const sizes = [10, 20, 50, 100];
  const examSize = state.examSize || 50;
  const practiceSize = state.practiceSize || 20;
  const pool = topic === 'All' ? allQuestions.length : (topics.find((t) => t.name === topic)?.count || 0);

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">ASSESSMENT</div>
          <h1>Practice &amp; Timed Exam</h1>
          <p>Practice shows the answer and source after each question. The timed exam shows results only after you submit.</p>
        </div>
      </div>

      <div className="grid-2">
        <section className="panel" style={{ padding: 26 }}>
          <div className="eyebrow">SET UP YOUR SESSION</div>
          <h3 style={{ marginBottom: 14 }}>Topic and length</h3>
          <div className="field">
            <label>Topic</label>
            <select className="select" value={topic} onChange={(e) => setTopic(e.target.value)}>
              <option value="All">All topics ({allQuestions.length.toLocaleString()})</option>
              {topics.map((t) => <option key={t.name} value={t.name}>{t.name} ({t.count})</option>)}
            </select>
          </div>
          <div className="field">
            <label>Practice questions per session</label>
            <div className="filter-row" style={{ marginBottom: 0 }}>
              {sizes.map((n) => (
                <button key={n} className={`filter-chip ${practiceSize === n ? 'selected' : ''}`} onClick={() => setState((p) => ({ ...p, practiceSize: n }))}>{n}</button>
              ))}
            </div>
          </div>
          <div className="field">
            <label>Exam questions (72 seconds each)</label>
            <div className="filter-row" style={{ marginBottom: 0 }}>
              {sizes.map((n) => (
                <button key={n} className={`filter-chip ${examSize === n ? 'selected' : ''}`} onClick={() => setState((p) => ({ ...p, examSize: n }))}>{n}</button>
              ))}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 8 }}>
            <button className="btn btn-gold" onClick={() => startSession('practice', topic)}>
              <Play size={16} /> Practice {Math.min(practiceSize, pool)}
            </button>
            <button className="btn btn-burgundy" onClick={() => startSession('exam', topic)}>
              <Clock3 size={16} /> Timed Exam {Math.min(examSize, pool)} ({Math.round(Math.min(examSize, pool) * 1.2)} min)
            </button>
          </div>
        </section>

        <section className="panel">
          <div className="eyebrow">HOW IT WORKS</div>
          <h3 style={{ marginBottom: 16 }}>Before you begin</h3>
          {[
            'Questions are drawn at random. Questions you have not answered yet come first.',
            'Read every number, unit and condition carefully. Many wrong options differ by one value.',
            'Use the question palette to jump between answered and flagged questions.',
            'Pass target is 80%. Every answer is saved to your progress, in practice and in exams.'
          ].map((rule) => (
            <div key={rule} className="setting-row">
              <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                <CheckCircle2 size={17} style={{ color: 'var(--olive2)', flexShrink: 0, marginTop: 2 }} />
                <span style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.5 }}>{rule}</span>
              </div>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}

/* ==================== GROUP D2-D6: INDIVIDUAL MCQ & PALETTE ==================== */
function QuizSessionScreen({
  mode, questions, qIdx, setQIdx, answers, selectAnswer,
  bookmarks, toggleBookmark, flagged, setFlagged, secondsLeft, onRequestSubmit, onExit
}) {
  const q = questions[qIdx];
  if (!q) return null;

  const chosen = answers[q.id];
  const showFeedback = mode !== 'exam' && chosen !== undefined;
  const isBookmarked = bookmarks.includes(q.id);
  const isFlagged = flagged.includes(q.id);

  const fmtTime = (sec) => {
    const m = Math.floor(sec / 60).toString().padStart(2, '0');
    const s = (sec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const toggleFlag = () => {
    setFlagged((prev) => (prev.includes(q.id) ? prev.filter((x) => x !== q.id) : [...prev, q.id]));
  };

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
        <button className="btn btn-outline btn-small" onClick={onExit}>
          <ChevronLeft size={15} /> Exit Session
        </button>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="tag olive">Question {qIdx + 1} of {questions.length}</span>
          {mode === 'exam' && (
            <div className="timer-pill">
              <Clock3 size={15} /> {fmtTime(secondsLeft)}
            </div>
          )}
        </div>
      </div>

      <div className="quiz-grid">
        <section className="panel">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="tag olive">{q.topic}</span>
            <span className="tag gold">{q.difficulty}</span>
            <span className="tag">{q.id}</span>
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
              <button className="btn btn-outline btn-small" onClick={toggleFlag}>
                <AlertTriangle size={13} style={{ color: isFlagged ? 'var(--gold)' : 'var(--muted)' }} />
                {isFlagged ? 'Flagged' : 'Flag'}
              </button>
              <button className="btn btn-outline btn-small" onClick={() => toggleBookmark(q.id)}>
                <Bookmark size={13} style={{ color: isBookmarked ? 'var(--gold)' : 'var(--muted)' }} />
                {isBookmarked ? 'Saved' : 'Save'}
              </button>
            </div>
          </div>

          <h2 className="question-title">{q.question}</h2>

          <div className="option-list">
            {q.options.map((opt, idx) => {
              let cls = 'option-btn';
              if (showFeedback) {
                if (idx === q.correct_option_index) cls += ' correct';
                else if (idx === chosen) cls += ' incorrect';
              } else if (idx === chosen) {
                cls += ' selected';
              }
              return (
                <button key={idx} className={cls} onClick={() => selectAnswer(q, idx)}>
                  <span className="option-letter">{String.fromCharCode(65 + idx)}</span>
                  <span style={{ flex: 1 }}>{opt}</span>
                  {showFeedback && idx === q.correct_option_index && <CheckCircle2 size={18} style={{ color: 'var(--olive2)' }} />}
                </button>
              );
            })}
          </div>

          {showFeedback && (
            <div className="citation-box">
              <b>Why this is correct</b>
              <p>{q.explanation}</p>
              {q.source_quote && <p dir="auto" style={{ fontStyle: 'italic', opacity: 0.85 }}>&ldquo;{q.source_quote}&rdquo;</p>}
              {q.notes && <p className="question-note"><strong>Note:</strong> {q.notes}</p>}
              <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--line)', fontWeight: 700, fontSize: 12.5 }}>
                Source: {q.source_abbr}, {q.section}, p. {q.page}{q.pdf_page ? ` (PDF p. ${q.pdf_page})` : ''}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 22, paddingTop: 16, borderTop: '1px solid var(--line)', gap: 10, flexWrap: 'wrap' }}>
            <button className="btn btn-outline" disabled={qIdx === 0} onClick={() => setQIdx((i) => Math.max(0, i - 1))}>
              <ChevronLeft size={15} /> Previous
            </button>
            <div style={{ display: 'flex', gap: 10 }}>
              <button className="btn btn-burgundy" onClick={onRequestSubmit}>Submit</button>
              {qIdx < questions.length - 1 && (
                <button className="btn btn-gold" onClick={() => setQIdx((i) => Math.min(questions.length - 1, i + 1))}>
                  Next <ChevronRight size={15} />
                </button>
              )}
            </div>
          </div>
        </section>

        <aside className="panel" style={{ height: 'fit-content' }}>
          <div className="eyebrow">NAVIGATION</div>
          <h3>Question Palette</h3>
          <div className="palette-grid">
            {questions.map((item, idx) => {
              let cls = 'pal-num';
              if (idx === qIdx) cls += ' current';
              else if (flagged.includes(item.id)) cls += ' flagged';
              else if (answers[item.id] !== undefined) cls += ' answered';
              return (
                <button key={item.id} className={cls} onClick={() => setQIdx(idx)}>
                  {idx + 1}
                </button>
              );
            })}
          </div>
          <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--line)', fontSize: 12, color: 'var(--muted)', display: 'grid', gap: 6 }}>
            <div>Answered: <b style={{ color: 'var(--text)' }}>{Object.keys(answers).length} / {questions.length}</b></div>
            <div>Flagged for Review: <b style={{ color: 'var(--gold)' }}>{flagged.length}</b></div>
          </div>
        </aside>
      </div>
    </>
  );
}

/* ==================== GROUP D7-D9: RESULTS & REVIEW ALL ANSWERS ==================== */
function ResultsScreen({ result, navigate, startSession }) {
  const [showReview, setShowReview] = useState(false);
  const [onlyWrong, setOnlyWrong] = useState(true);

  if (!result) {
    return (
      <div className="panel" style={{ textAlign: 'center', padding: 40 }}>
        <h3>No completed session yet</h3>
        <button className="btn btn-burgundy" style={{ marginTop: 12 }} onClick={() => startSession('practice', 'All')}>Start Practice</button>
      </div>
    );
  }

  const wrong = result.questions.filter((q) => result.answers[q.id] !== q.correct_option_index);
  const list = onlyWrong ? wrong : result.questions;

  return (
    <>
      <section className="panel" style={{ maxWidth: 680, margin: '0 auto 22px', textAlign: 'center', padding: 30 }}>
        <img src="./assets/trophy-3d.jpg" alt="Result" style={{ width: 96, height: 96, borderRadius: 22, margin: '0 auto 14px', border: '1px solid rgba(208,178,114,0.45)' }} />
        <div className="eyebrow">SESSION COMPLETE | {result.id}</div>
        <h1 style={{ font: '800 26px Manrope, sans-serif', margin: '4px 0 12px' }}>
          {result.scorePct >= 80 ? 'Pass: strong performance' : 'Below the 80% pass target'}
        </h1>
        <div className="progress-ring" style={{ width: 116, height: 116, margin: '12px auto 18px', background: `conic-gradient(var(--olive2) 0 ${result.scorePct}%, var(--panel2) ${result.scorePct}% 100%)` }}>
          <div><b style={{ fontSize: 28 }}>{result.scorePct}%</b><small>SCORE</small></div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 28, marginBottom: 22 }}>
          <div><b style={{ fontSize: 19, color: 'var(--olive2)' }}>{result.correct}</b><small style={{ display: 'block', color: 'var(--muted)' }}>Correct</small></div>
          <div><b style={{ fontSize: 19, color: '#e28e95' }}>{result.incorrect}</b><small style={{ display: 'block', color: 'var(--muted)' }}>Wrong or skipped</small></div>
          <div><b style={{ fontSize: 19 }}>{result.total}</b><small style={{ display: 'block', color: 'var(--muted)' }}>Total</small></div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-burgundy" onClick={() => setShowReview((v) => !v)}>{showReview ? 'Hide review' : 'Review answers'}</button>
          {wrong.length > 0 && <button className="btn btn-gold" onClick={() => startSession('revision', 'All', wrong, wrong.length)}>Retry the {wrong.length} missed</button>}
          <button className="btn btn-outline" onClick={() => navigate('dashboard')}>Dashboard</button>
        </div>
      </section>

      {showReview && (
        <section className="panel">
          <div className="panel-head">
            <h3>Answer review</h3>
            <div className="filter-row" style={{ margin: 0 }}>
              <button className={`filter-chip ${onlyWrong ? 'selected' : ''}`} onClick={() => setOnlyWrong(true)}>Missed ({wrong.length})</button>
              <button className={`filter-chip ${!onlyWrong ? 'selected' : ''}`} onClick={() => setOnlyWrong(false)}>All ({result.questions.length})</button>
            </div>
          </div>
          {list.length === 0 && <p style={{ color: 'var(--muted)' }}>No missed questions in this session.</p>}
          {list.map((q) => {
            const picked = result.answers[q.id];
            const ok = picked === q.correct_option_index;
            return (
              <div key={q.id} className="review-item">
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 6 }}>
                  <span className={`tag ${ok ? 'olive' : 'burgundy'}`}>{ok ? 'Correct' : picked === undefined ? 'Skipped' : 'Wrong'}</span>
                  <span className="tag">{q.id}</span>
                </div>
                <b style={{ display: 'block', marginBottom: 6 }}>{q.question}</b>
                {!ok && picked !== undefined && <small style={{ display: 'block', color: '#e28e95' }}>Your answer: {q.options[picked]}</small>}
                <small style={{ display: 'block', color: 'var(--olive2)', fontWeight: 700 }}>Correct answer: {q.options[q.correct_option_index]}</small>
                <small style={{ display: 'block', color: 'var(--muted)', marginTop: 4 }}>{q.explanation}</small>
                {q.notes && <small className="question-note" style={{ display: 'block', marginTop: 4 }}><strong>Note:</strong> {q.notes}</small>}
                <small style={{ display: 'block', color: 'var(--muted)', marginTop: 4 }}>Source: {q.source_abbr}, {q.section}, p. {q.page}</small>
              </div>
            );
          })}
        </section>
      )}
    </>
  );
}

/* ==================== GROUP E: LEARNING MANAGEMENT ==================== */
function LearningManagementScreen({ allQuestions, state, incorrectIds, toggleBookmark, startSession }) {
  const [tab, setTab] = useState('incorrect');
  const [limit, setLimit] = useState(50);

  const bookmarkedList = useMemo(() => allQuestions.filter((q) => state.bookmarks.includes(q.id)), [allQuestions, state.bookmarks]);
  const incorrectSet = useMemo(() => new Set(incorrectIds), [incorrectIds]);
  const incorrectList = useMemo(() => allQuestions.filter((q) => incorrectSet.has(q.id)), [allQuestions, incorrectSet]);
  const attemptedList = useMemo(() => allQuestions.filter((q) => state.attempts[q.id]), [allQuestions, state.attempts]);

  const activeList = tab === 'bookmarked' ? bookmarkedList : tab === 'incorrect' ? incorrectList : attemptedList;

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">REVISION</div>
          <h1>Saved Questions &amp; Mistakes</h1>
          <p>Questions you got wrong stay here until you answer them correctly.</p>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-burgundy" disabled={!incorrectList.length} onClick={() => startSession('revision', 'All', incorrectList)}>
            <RefreshCw size={15} /> Revise mistakes ({incorrectList.length})
          </button>
          <button className="btn btn-gold" disabled={!bookmarkedList.length} onClick={() => startSession('revision', 'All', bookmarkedList)}>
            <Bookmark size={15} /> Revise saved ({bookmarkedList.length})
          </button>
        </div>
      </div>

      <div className="filter-row">
        {[
          { id: 'incorrect', label: `Mistakes (${incorrectList.length})` },
          { id: 'bookmarked', label: `Saved (${bookmarkedList.length})` },
          { id: 'attempted', label: `Answered (${attemptedList.length})` },
          { id: 'history', label: `Session history (${(state.history || []).length})` }
        ].map((t) => (
          <button key={t.id} className={`filter-chip ${tab === t.id ? 'selected' : ''}`} onClick={() => { setTab(t.id); setLimit(50); }}>{t.label}</button>
        ))}
      </div>

      {tab === 'history' ? (
        <section className="panel">
          {(state.history || []).length === 0 ? (
            <p style={{ color: 'var(--muted)', margin: 0 }}>Finish a practice or exam session to see it here.</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Session</th><th>Date</th><th>Mode</th><th>Score</th><th>Result</th></tr></thead>
                <tbody>
                  {state.history.map((h) => (
                    <tr key={h.id}>
                      <td><b>{h.id}</b></td><td>{h.date}</td><td style={{ textTransform: 'capitalize' }}>{h.mode}</td>
                      <td>{h.correct} / {h.total}</td>
                      <td><span className={`tag ${h.scorePct >= 80 ? 'olive' : 'burgundy'}`}>{h.scorePct}%</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <section className="panel">
          {activeList.length === 0 ? (
            <p style={{ color: 'var(--muted)', margin: 0 }}>Nothing here yet. Practice some questions first.</p>
          ) : (
            <>
              {activeList.slice(0, limit).map((q) => (
                <div key={q.id} className="setting-row">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', gap: 6, marginBottom: 6, flexWrap: 'wrap' }}>
                      <span className="tag olive">{q.topic}</span>
                      <span className="tag">{q.id}</span>
                    </div>
                    <b style={{ fontSize: 13.5, display: 'block' }}>{q.question}</b>
                    <small style={{ color: 'var(--olive2)', display: 'block', marginTop: 4 }}>Answer: {q.options[q.correct_option_index]}</small>
                  </div>
                  <button className="btn btn-outline btn-small" onClick={() => toggleBookmark(q.id)}>
                    {state.bookmarks.includes(q.id) ? 'Unsave' : 'Save'}
                  </button>
                </div>
              ))}
              {activeList.length > limit && (
                <div style={{ textAlign: 'center', paddingTop: 12 }}>
                  <button className="btn btn-outline btn-small" onClick={() => setLimit((l) => l + 50)}>Show more ({activeList.length - limit} left)</button>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}

/* ==================== GROUP F: DOCUMENT LIBRARY & WARM IVORY PDF READER ==================== */
function SourceLibraryScreen({ sources, startSession }) {
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(30);
  const term = search.trim().toLowerCase();
  const list = sources.filter((s) => !term || `${s.abbr} ${s.title} ${s.category}`.toLowerCase().includes(term));
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">SOURCES</div>
          <h1>Source Documents ({sources.length})</h1>
          <p>Every question in the bank was checked word for word against one of these documents.</p>
        </div>
      </div>
      <div className="toolbar">
        <div className="search-box">
          <Search size={16} />
          <input placeholder="Search by number or title, for example GI 2.100..." value={search} onChange={(e) => { setSearch(e.target.value); setLimit(30); }} />
        </div>
      </div>
      {list.length === 0 && <p style={{ color: 'var(--muted)' }}>No matching document.</p>}
      <div className="grid-3">
        {list.slice(0, limit).map((s, i) => (
          <div key={s.abbr} className="panel" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <span className={`tag ${ACCENTS[i % 3]}`}>{s.abbr}</span>
                <small style={{ color: 'var(--muted)' }}>{s.category}</small>
              </div>
              <b style={{ fontSize: 14, display: 'block', marginBottom: 6 }}>{s.title}</b>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 10, borderTop: '1px solid var(--line)' }}>
              <small style={{ color: 'var(--gold)', fontWeight: 700 }}>{s.count.toLocaleString()} questions</small>
              <button className="btn btn-burgundy btn-small" onClick={() => startSession('practice', s.abbr)}>Practice</button>
            </div>
          </div>
        ))}
      </div>
      {list.length > limit && (
        <div style={{ textAlign: 'center', paddingTop: 14 }}>
          <button className="btn btn-outline btn-small" onClick={() => setLimit((l) => l + 30)}>Show more ({list.length - limit} left)</button>
        </div>
      )}
    </>
  );
}

/* ==================== GROUP G: ANALYTICS & ACHIEVEMENTS ==================== */
function AnalyticsScreen({ allQuestions, topics, state, accuracy, totalAttempted, startSession }) {
  const topicStats = useMemo(() => topics.map((t) => {
    const qs = allQuestions.filter((q) => q.topic === t.name);
    const done = qs.filter((q) => state.attempts[q.id]);
    const ok = done.filter((q) => state.attempts[q.id].correct);
    return { name: t.name, attempted: done.length, total: qs.length, pct: done.length ? Math.round((ok.length / done.length) * 100) : null };
  }), [topics, allQuestions, state.attempts]);

  const ranked = topicStats.filter((t) => t.attempted >= 5).sort((a, b) => a.pct - b.pct);
  const weakest = ranked[0];
  const recent = [...(state.history || [])].slice(0, 10).reverse();

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">PERFORMANCE</div>
          <h1>Accuracy, Progress &amp; Weak Areas</h1>
          <p>Worked out from your own answers on this device.</p>
        </div>
      </div>

      <div className="grid-2">
        <section className="panel">
          <div className="panel-head">
            <div><div className="eyebrow">LAST {recent.length || 0} SESSIONS</div><h3>Session scores</h3></div>
            <span className="tag olive">Overall: {accuracy}%</span>
          </div>
          {recent.length === 0 ? (
            <p style={{ color: 'var(--muted)' }}>Finish a session to see your score trend.</p>
          ) : (
            <svg viewBox="0 0 420 170" style={{ width: '100%', height: 180 }}>
              <line x1="20" x2="400" y1={150 - 80 * 1.2} y2={150 - 80 * 1.2} stroke="#d0b272" strokeDasharray="4 4" strokeWidth="1" />
              <text x="402" y={150 - 80 * 1.2 + 3} fill="#d0b272" fontSize="9">80%</text>
              <polyline fill="none" stroke="#c5ca7b" strokeWidth="3"
                points={recent.map((h, i) => `${20 + (recent.length > 1 ? (i * 380) / (recent.length - 1) : 190)},${150 - h.scorePct * 1.2}`).join(' ')} />
              {recent.map((h, i) => {
                const x = 20 + (recent.length > 1 ? (i * 380) / (recent.length - 1) : 190);
                return (
                  <g key={h.id}>
                    <circle cx={x} cy={150 - h.scorePct * 1.2} r="4.5" fill="#d0b272" />
                    <text x={x} y="166" textAnchor="middle" fill="#a9ab9a" fontSize="10">{h.scorePct}%</text>
                  </g>
                );
              })}
            </svg>
          )}
        </section>

        <section className="panel">
          <div className="eyebrow">BY TOPIC</div>
          <h3 style={{ marginBottom: 14 }}>Topic breakdown</h3>
          <div style={{ maxHeight: 360, overflowY: 'auto', paddingRight: 4 }}>
            {topicStats.map((t) => (
              <div key={t.name} style={{ marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, gap: 8 }}>
                  <span>{t.name}</span>
                  <b style={{ color: 'var(--olive2)', whiteSpace: 'nowrap' }}>{t.pct === null ? 'not started' : `${t.pct}%`} ({t.attempted}/{t.total})</b>
                </div>
                <div className="progress-bar"><i style={{ width: `${t.pct === null ? 0 : Math.max(3, t.pct)}%` }} /></div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="panel" style={{ borderColor: 'rgba(208, 178, 114, 0.4)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14 }}>
        <div>
          <div className="eyebrow" style={{ color: 'var(--gold)' }}>WEAK AREA</div>
          <h3>{weakest ? `Focus on: ${weakest.name} (${weakest.pct}%)` : 'Not enough answers yet'}</h3>
          <p style={{ color: 'var(--muted)', fontSize: 12.5, margin: '4px 0 0' }}>
            {weakest ? `Lowest score among topics with at least 5 answers. Total answered: ${totalAttempted}.` : 'Answer at least 5 questions in a topic to rank it.'}
          </p>
        </div>
        {weakest && <button className="btn btn-burgundy" onClick={() => startSession('practice', weakest.name)}>Practice {weakest.name}</button>}
      </section>
    </>
  );
}

function AchievementsScreen({ totalAttempted, accuracy, streakDays, bankSize }) {
  const badges = [
    { title: 'First Safety Step', desc: 'Answer your first question.', unlocked: totalAttempted >= 1 },
    { title: 'Precision Inspector', desc: 'Reach 80% accuracy over at least 50 answers.', unlocked: accuracy >= 80 && totalAttempted >= 50 },
    { title: 'Consistent Learner', desc: 'Study 7 days in a row.', unlocked: streakDays >= 7 },
    { title: 'Batch Pioneer', desc: 'Answer 500 different questions.', unlocked: totalAttempted >= 500 },
    { title: 'Safety Champion', desc: 'Answer 2,500 questions with 90% accuracy.', unlocked: totalAttempted >= 2500 && accuracy >= 90 },
    { title: 'Full Bank', desc: `Answer all ${bankSize.toLocaleString()} questions in the bank.`, unlocked: totalAttempted >= bankSize }
  ];

  return (
    <>
      <div className="panel" style={{ display: 'flex', alignItems: 'center', gap: 22, marginBottom: 20, flexWrap: 'wrap' }}>
        <img src="./assets/trophy-3d.jpg" alt="Trophy" style={{ width: 94, height: 94, borderRadius: 20, border: '1px solid rgba(208,178,114,0.45)' }} />
        <div style={{ flex: 1 }}>
          <div className="eyebrow" style={{ color: 'var(--gold)' }}>MILESTONES</div>
          <h2 style={{ font: '800 24px Manrope, sans-serif', margin: '4px 0 6px' }}>Badges</h2>
          <p style={{ color: 'var(--muted)', fontSize: 13, margin: 0 }}>{badges.filter((b) => b.unlocked).length} of {badges.length} unlocked.</p>
        </div>
      </div>
      <div className="grid-3">
        {badges.map((b) => (
          <div key={b.title} className="panel" style={{ opacity: b.unlocked ? 1 : 0.58 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div className={`stat-icon ${b.unlocked ? 'gold' : ''}`}><Trophy size={20} /></div>
              <span className={`tag ${b.unlocked ? 'olive' : ''}`}>{b.unlocked ? 'Unlocked' : 'Locked'}</span>
            </div>
            <b style={{ fontSize: 14, display: 'block', marginBottom: 5 }}>{b.title}</b>
            <p style={{ fontSize: 12, color: 'var(--muted)', margin: 0, lineHeight: 1.5 }}>{b.desc}</p>
          </div>
        ))}
      </div>
    </>
  );
}

/* ==================== GROUP H: PROFILE, SETTINGS, OFFLINE MODE & SUPPORT ==================== */
const UPDATE_TEXT = {
  '': 'Not checked for updates yet.',
  current: 'This is the newest version.',
  checking: 'Looking for an update...',
  ready: 'An update is ready. It opens when you tap Update now, or the next time the app starts.',
  offline: 'Could not reach the website. The app keeps working and looks again when there is internet.',
  'needs-apk': 'There is a newer version, but it needs a new app file (APK). New questions still arrive by themselves.',
  skipped: 'The newest update did not open properly on this phone, so the app kept the version that works.'
};

function SettingsScreen({ state, setState, notify, onExport, onRestore, account, syncInfo, actions, recoveryMode, appUpdate, onCheckUpdate }) {
  const restoreRef = useRef(null);
  const [name, setName] = useState(state.user.name);
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">ACCOUNT</div>
          <h1>Profile, Backup &amp; Settings</h1>
          <p>Progress is always saved on this device. Sign in to sync it between your phone and PC.</p>
        </div>
      </div>


      <SyncPanel account={account} syncInfo={syncInfo} actions={actions} recoveryMode={recoveryMode} />
      <div className="grid-2-eq">
        <section className="panel">
          <div className="field">
            <label>Display name</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input value={name} onChange={(e) => setName(e.target.value)} />
              <button className="btn btn-outline btn-small" onClick={() => { setState((p) => ({ ...p, user: { ...p.user, name: name.trim() || p.user.name } })); notify('Name saved.'); }}>Save</button>
            </div>
          </div>
          <div className="setting-row">
            <div>
              <b>Daily target</b>
              <small style={{ display: 'block', color: 'var(--muted)' }}>Questions per day</small>
            </div>
            <div className="filter-row" style={{ margin: 0 }}>
              {[20, 50, 100].map((n) => (
                <button key={n} className={`filter-chip ${state.user.dailyTarget === n ? 'selected' : ''}`} onClick={() => setState((p) => ({ ...p, user: { ...p.user, dailyTarget: n } }))}>{n}</button>
              ))}
            </div>
          </div>
          <div className="setting-row">
            <div>
              <b>Appearance</b>
              <small style={{ display: 'block', color: 'var(--muted)' }}>{state.dark ? 'Dark theme' : 'Light theme'}</small>
            </div>
            <button className={`toggle ${state.dark ? 'on' : ''}`} onClick={() => setState((prev) => ({ ...prev, dark: !prev.dark }))} aria-label="Toggle theme"><i /></button>
          </div>
        </section>

        <section className="panel">
          <div className="eyebrow">BACKUP</div>
          <h3 style={{ marginBottom: 14 }}>Move or protect your progress</h3>
          <div className="setting-row">
            <div>
              <b>Export progress</b>
              <small style={{ display: 'block', color: 'var(--muted)' }}>{Object.keys(state.attempts).length} answers, {state.bookmarks.length} saved, {(state.history || []).length} sessions</small>
            </div>
            <button className="btn btn-gold btn-small" onClick={onExport}><Download size={14} /> Export</button>
          </div>
          <div className="setting-row">
            <div>
              <b>Restore from backup</b>
              <small style={{ display: 'block', color: 'var(--muted)' }}>Replaces the progress on this device</small>
            </div>
            <input ref={restoreRef} type="file" accept={isNative ? undefined : '.json'} style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; if (f) onRestore(f); e.target.value = ''; }} />
            <button className="btn btn-outline btn-small" onClick={() => restoreRef.current?.click()}><Upload size={14} /> Restore</button>
          </div>
          <div className="setting-row">
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <HelpCircle size={18} style={{ color: 'var(--olive2)' }} />
              <div>
                <b>Offline use</b>
                <small style={{ display: 'block', color: 'var(--muted)' }}>{isNative ? 'All questions and the Master Series are inside this app. They work without internet from the first time you open it.' : 'After the first load, questions and the Master Series work without internet.'}</small>
              </div>
            </div>
          </div>
          <div className="setting-row">
            <div>
              <b>App version</b>
              <small style={{ display: 'block', color: 'var(--muted)' }}>{isNative ? UPDATE_TEXT[appUpdate] : 'Updates install by themselves when the app opens with internet.'}</small>
            </div>
            <span className="tag olive">{APP_VERSION}</span>
          </div>
          {isNative && (
            <div className="setting-row">
              <div>
                <b>App updates</b>
                <small style={{ display: 'block', color: 'var(--muted)' }}>New questions and app changes download by themselves when there is internet.</small>
              </div>
              {appUpdate === 'ready'
                ? <button className="btn btn-gold btn-small" onClick={openAppUpdate}><RefreshCw size={14} /> Update now</button>
                : <button className="btn btn-outline btn-small" disabled={appUpdate === 'checking'} onClick={onCheckUpdate}><RefreshCw size={14} /> Check now</button>}
            </div>
          )}
        </section>
      </div>
    </>
  );
}

/* ==================== MASTER SERIES READER ==================== */
function MasterSeriesScreen() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [vol, setVol] = useState(1);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState({});
  const [showAll, setShowAll] = useState(false);
  const [limit, setLimit] = useState(25);

  useEffect(() => {
    fetch(`${BASE}data/master_series.json`)
      .then((r) => { if (!r.ok) throw new Error(); return r.json(); })
      .then(setItems)
      .catch(() => setError('The Master Series could not be loaded. Check your connection and try again.'));
  }, []);

  const volumes = useMemo(() => {
    const m = new Map();
    (items || []).forEach((x) => {
      const v = m.get(x.volume) || { volume: x.volume, title: x.volume_title, count: 0 };
      v.count += 1;
      m.set(x.volume, v);
    });
    return [...m.values()].sort((a, b) => a.volume - b.volume);
  }, [items]);

  const term = search.trim().toLowerCase();
  const list = useMemo(() => (items || [])
    .filter((x) => (term ? true : x.volume === vol))
    .filter((x) => !term || `${x.tag} ${x.question} ${x.answer} ${x.source}`.toLowerCase().includes(term))
    .sort((a, b) => a.volume - b.volume || a.number - b.number), [items, vol, term]);

  useEffect(() => { setLimit(25); }, [vol, term]);

  if (error) return <section className="panel"><h3>Master Series not loaded</h3><p style={{ color: 'var(--muted)' }}>{error}</p></section>;
  if (!items) return <section className="panel" style={{ textAlign: 'center', padding: 40 }}><h3>Loading the Master Series...</h3></section>;

  const current = volumes.find((v) => v.volume === vol);

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">READING MODE</div>
          <h1>HSE Manager Master Series</h1>
          <p>{items.length.toLocaleString()} questions with model answers across {volumes.length} volumes. Read, then reveal the answer.</p>
        </div>
      </div>

      <div className="toolbar">
        <div className="search-box">
          <Search size={16} />
          <input placeholder="Search all volumes..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <button className="btn btn-outline" onClick={() => setShowAll((v) => !v)}>{showAll ? 'Hide all answers' : 'Show all answers'}</button>
      </div>

      {!term && (
        <div className="vol-strip">
          {volumes.map((v) => (
            <button key={v.volume} className={`vol-chip ${v.volume === vol ? 'selected' : ''}`} onClick={() => setVol(v.volume)} title={v.title}>
              <b>Vol {v.volume}</b>
              <small>{v.count} Q&amp;As</small>
            </button>
          ))}
        </div>
      )}

      <section className="panel ivory-reader">
        <div className="eyebrow">{term ? `SEARCH RESULTS (${list.length})` : `VOLUME ${vol}`}</div>
        {!term && <h3 style={{ marginBottom: 14 }}>{current?.title}</h3>}
        {list.length === 0 && <p style={{ color: 'var(--muted)' }}>No matches.</p>}
        {list.slice(0, limit).map((x) => {
          const isOpen = showAll || open[x.id];
          return (
            <article key={x.id} className="ms-card">
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                <span className="tag gold">Vol {x.volume} Q{x.number}</span>
                <span className="tag olive">{x.tag}</span>
              </div>
              <div className="ms-text">{x.question}</div>
              {isOpen ? (
                <div className="ms-answer">
                  <b>Answer</b>
                  <div className="ms-text">{x.answer || 'No answer text found in the source volume.'}</div>
                  {x.source && <small style={{ display: 'block', marginTop: 8, color: 'var(--muted)' }}>Source: {x.source}</small>}
                  {x.audit && <div className="ms-audit"><b>Contradiction / evolution note</b><div className="ms-text">{x.audit}</div></div>}
                </div>
              ) : (
                <button className="btn btn-outline btn-small" style={{ marginTop: 10 }} onClick={() => setOpen((o) => ({ ...o, [x.id]: true }))}>Show answer</button>
              )}
            </article>
          );
        })}
        {list.length > limit && (
          <div style={{ textAlign: 'center', paddingTop: 12 }}>
            <button className="btn btn-outline btn-small" onClick={() => setLimit((l) => l + 25)}>Show more ({list.length - limit} left)</button>
          </div>
        )}
      </section>
    </>
  );
}

/* ==================== SYNC ACCOUNT ==================== */
function SyncPanel({ account, syncInfo, actions, recoveryMode }) {
  const [view, setView] = useState('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (fn) => {
    setBusy(true); setErr(''); setMsg('');
    try {
      const out = await fn();
      if (typeof out === 'string') setMsg(out);
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  if (!syncConfigured) {
    return (
      <section className="panel sync-panel">
        <div className="eyebrow">SYNC</div>
        <h3>Sync is not set up yet</h3>
        <p style={{ color: 'var(--muted)', fontSize: 13, margin: '6px 0 0' }}>Progress is saved on this device. Use Export and Restore below to move it.</p>
      </section>
    );
  }

  if (recoveryMode) {
    return (
      <section className="panel sync-panel">
        <div className="eyebrow">SYNC ACCOUNT</div>
        <h3 style={{ marginBottom: 12 }}>Choose a new password</h3>
        <form onSubmit={(e) => { e.preventDefault(); run(() => actions.newPassword(password)); }}>
          <div className="field"><label>New password</label><input type="password" minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
          {err && <p className="form-err">{err}</p>}
          <button className="btn btn-burgundy" disabled={busy}>{busy ? 'Saving...' : 'Save new password'}</button>
        </form>
      </section>
    );
  }

  if (account) {
    const status = syncInfo.status === 'syncing' ? 'Syncing...' : syncInfo.status === 'error' ? syncInfo.error :
      syncInfo.last ? `Last synced ${syncInfo.last.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Waiting to sync';
    return (
      <section className="panel sync-panel" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', minWidth: 0 }}>
          <div className="stat-icon"><Cloud size={19} /></div>
          <div style={{ minWidth: 0 }}>
            <div className="eyebrow">SYNC ON</div>
            <b style={{ display: 'block', overflowWrap: 'anywhere' }}>{account.email}</b>
            <small style={{ color: syncInfo.status === 'error' ? '#e28e95' : 'var(--muted)' }}>{status}</small>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-gold btn-small" onClick={actions.syncNow} disabled={syncInfo.status === 'syncing'}><RefreshCw size={14} /> Sync now</button>
          <button className="btn btn-outline btn-small" onClick={() => run(actions.signOut)}>Sign out</button>
        </div>
      </section>
    );
  }

  const submit = (e) => {
    e.preventDefault();
    if (view === 'signin') run(() => actions.signIn(email.trim(), password));
    else if (view === 'signup') run(() => actions.signUp(email.trim(), password));
    else run(() => actions.reset(email.trim()));
  };

  return (
    <section className="panel sync-panel">
      <div className="eyebrow">SYNC ACCOUNT</div>
      <h3 style={{ marginBottom: 6 }}>{view === 'signin' ? 'Sign in to sync phone and PC' : view === 'signup' ? 'Create a sync account' : 'Reset your password'}</h3>
      <p style={{ color: 'var(--muted)', fontSize: 12.5, margin: '0 0 14px' }}>
        {view === 'reset' ? 'We will email you a link to choose a new password.' : 'Use the same email and password on every device. Progress on this device is kept and merged.'}
      </p>
      <form onSubmit={submit} className="sync-form">
        <div className="field"><label>Email</label><input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
        {view !== 'reset' && (
          <div className="field"><label>Password</label><input type="password" minLength={6} autoComplete={view === 'signup' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
        )}
        {err && <p className="form-err">{err}</p>}
        {msg && <p className="form-ok">{msg}</p>}
        <button className="btn btn-burgundy" disabled={busy}>
          {busy ? 'Please wait...' : view === 'signin' ? 'Sign in' : view === 'signup' ? 'Create account' : 'Send reset email'}
        </button>
      </form>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 14, fontSize: 12.5 }}>
        {view !== 'signin' && <button className="link-btn" onClick={() => { setView('signin'); setErr(''); setMsg(''); }}>I have an account</button>}
        {view !== 'signup' && <button className="link-btn" onClick={() => { setView('signup'); setErr(''); setMsg(''); }}>Create account</button>}
        {view !== 'reset' && <button className="link-btn" onClick={() => { setView('reset'); setErr(''); setMsg(''); }}>Forgot password?</button>}
      </div>
    </section>
  );
}
