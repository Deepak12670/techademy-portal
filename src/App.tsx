import { motion } from 'framer-motion';
import { useEffect } from 'react';
import { actions, getState, useStore, me, type Route } from './lib/store';
import { Toasts } from './components/ui';
import { ErrorBoundary } from './components/ErrorBoundary';
import Login from './pages/Login';
import ChangePassword from './pages/ChangePassword';
import { Loader2 } from 'lucide-react';
import Landing from './pages/Landing';
import LearnerHome from './pages/learner/Home';
import Precheck from './pages/learner/Precheck';
import Exam from './pages/learner/Exam';
import Done from './pages/learner/Done';
import Live from './pages/proctor/Live';
import Monitor from './pages/proctor/Monitor';
import Queue from './pages/proctor/Queue';
import Review from './pages/proctor/Review';
import ProctorQuestions from './pages/proctor/Questions';
import Batches, { BatchPage } from './pages/proctor/Batches';
import Admin from './pages/admin/Admin';
import type { Role } from './lib/types';

const ALLOWED: Record<Route['name'], Role[]> = {
  home: ['learner', 'proctor', 'admin'],
  login: ['learner', 'proctor', 'admin'],
  'change-password': ['learner', 'proctor', 'admin'],
  'learner-home': ['learner'], precheck: ['learner'], exam: ['learner'], 'learner-done': ['learner'],
  'proctor-live': ['proctor', 'admin'], 'proctor-monitor': ['proctor', 'admin'], 'proctor-queue': ['proctor', 'admin'], 'proctor-review': ['proctor', 'admin'], 'proctor-questions': ['proctor', 'admin'], 'proctor-batches': ['proctor', 'admin'], 'proctor-batch': ['proctor', 'admin'],
  admin: ['admin'],
};

function toHash(r: Route): string {
  switch (r.name) {
    case 'precheck': case 'exam': case 'learner-done': case 'proctor-monitor': case 'proctor-review': return `${r.name}--${r.attemptId}`;
    case 'admin': return `admin-${r.tab}`;
    case 'proctor-batch': return `proctor-batch--${encodeURIComponent(r.batch)}`;
    default: return r.name;
  }
}
function fromHash(h: string): Route | null {
  const [name, id] = h.replace(/^#/, '').split('--');
  if (!name) return null;
  if (name === 'proctor-batch' && id) return { name, batch: decodeURIComponent(id) };
  if (name.startsWith('admin-')) return { name: 'admin', tab: name.slice(6) as never };
  if (id && ['precheck', 'exam', 'learner-done', 'proctor-monitor', 'proctor-review'].includes(name)) return { name, attemptId: id } as Route;
  if (['home', 'login', 'change-password', 'learner-home', 'proctor-live', 'proctor-queue', 'proctor-questions', 'proctor-batches'].includes(name)) return { name } as Route;
  return null;
}

const INITIAL_HASH = typeof location !== 'undefined' ? location.hash : ''; // read before the first render rewrites it

function home(role: Role): Route {
  return role === 'learner' ? { name: 'learner-home' } : role === 'proctor' ? { name: 'proctor-live' } : { name: 'admin', tab: 'overview' };
}

export default function App() {
  const s = useStore();
  const user = me(s);
  const r = s.route;

  // hash <-> route
  useEffect(() => {
    const h = '#' + toHash(r);
    if (location.hash !== h) { try { history.replaceState(null, '', h); } catch { /* sandboxed */ } }
  }, [r]);
  useEffect(() => {
    // open the page named in the address (e.g. a bookmarked #login) on first load
    const first = fromHash(INITIAL_HASH);
    if (first && toHash(first) !== toHash(getState().route)) actions.navigate(first);
    const on = () => { const nr = fromHash(location.hash); if (nr && toHash(nr) !== toHash(getState().route)) actions.navigate(nr); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  // route guard (production: enforced again by RLS on every query)
  let view: Route = r;
  if (!user) view = r.name === 'login' ? r : { name: 'home' };
  else if (r.name === 'home') view = r; // the homepage is open to everyone, signed in or not
  else if (r.name === 'login' || !ALLOWED[r.name].includes(user.role)) view = home(user.role);
  if (user?.mustChangePassword && view.name !== 'home') view = { name: 'change-password' }; // first sign-in: set your own password
  if (s.loading && (user || r.name !== 'home')) {
    return (
      <div className="grid min-h-screen place-items-center bg-white text-ink-500">
        <p className="flex items-center gap-2 text-sm"><Loader2 size={18} className="animate-spin text-brand-600" />Loading your portal…</p>
      </div>
    );
  }
  if (user && 'attemptId' in view && !s.attempts[view.attemptId]) view = home(user.role);
  if (user?.role === 'learner' && 'attemptId' in view && s.attempts[view.attemptId].userId !== user.id) view = home('learner');

  const page = (() => {
    switch (view.name) {
      case 'home': return <Landing />;
      case 'login': return <Login />;
      case 'change-password': return <ChangePassword />;
      case 'learner-home': return <LearnerHome />;
      case 'precheck': return <Precheck attemptId={view.attemptId} />;
      case 'exam': return <Exam attemptId={view.attemptId} />;
      case 'learner-done': return <Done attemptId={view.attemptId} />;
      case 'proctor-live': return <Live />;
      case 'proctor-monitor': return <Monitor attemptId={view.attemptId} />;
      case 'proctor-queue': return <Queue />;
      case 'proctor-review': return <Review attemptId={view.attemptId} />;
      case 'proctor-questions': return <ProctorQuestions />;
      case 'proctor-batches': return <Batches />;
      case 'proctor-batch': return <BatchPage key={view.batch + (view.examId ?? '') + (view.tab ?? '')} batch={view.batch} tab={view.tab} examId={view.examId} />;
      case 'admin': return <Admin tab={view.tab} />;
    }
  })();

  return (
    <>
      {/* enter-only transition: an exit animation would hold the old page while the store ticks */}
      <motion.div key={view.name + ('attemptId' in view ? view.attemptId : '') + ('tab' in view ? view.tab : '')} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }} className="min-h-full">
        <ErrorBoundary resetKey={toHash(view)}>{page}</ErrorBoundary>
      </motion.div>
      <Toasts />
    </>
  );
}
