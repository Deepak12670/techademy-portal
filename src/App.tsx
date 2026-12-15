import { motion } from 'framer-motion';
import { useEffect } from 'react';
import { actions, getState, useStore, me, type Route } from './lib/store';
import { Toasts } from './components/ui';
import { ErrorBoundary } from './components/ErrorBoundary';
import Login from './pages/Login';
import Landing from './pages/Landing';
import LearnerHome from './pages/learner/Home';
import Precheck from './pages/learner/Precheck';
import Exam from './pages/learner/Exam';
import Done from './pages/learner/Done';
import Live from './pages/proctor/Live';
import Monitor from './pages/proctor/Monitor';
import Queue from './pages/proctor/Queue';
import Review from './pages/proctor/Review';
import Admin from './pages/admin/Admin';
import type { Role } from './lib/types';

const ALLOWED: Record<Route['name'], Role[]> = {
  home: ['learner', 'proctor', 'admin'],
  login: ['learner', 'proctor', 'admin'],
  'learner-home': ['learner'], precheck: ['learner'], exam: ['learner'], 'learner-done': ['learner'],
  'proctor-live': ['proctor', 'admin'], 'proctor-monitor': ['proctor', 'admin'], 'proctor-queue': ['proctor', 'admin'], 'proctor-review': ['proctor', 'admin'],
  admin: ['admin'],
};

function toHash(r: Route): string {
  switch (r.name) {
    case 'precheck': case 'exam': case 'learner-done': case 'proctor-monitor': case 'proctor-review': return `${r.name}--${r.attemptId}`;
    case 'admin': return `admin-${r.tab}`;
    default: return r.name;
  }
}
function fromHash(h: string): Route | null {
  const [name, id] = h.replace(/^#/, '').split('--');
  if (!name) return null;
  if (name.startsWith('admin-')) return { name: 'admin', tab: name.slice(6) as never };
  if (id && ['precheck', 'exam', 'learner-done', 'proctor-monitor', 'proctor-review'].includes(name)) return { name, attemptId: id } as Route;
  if (['home', 'login', 'learner-home', 'proctor-live', 'proctor-queue'].includes(name)) return { name } as Route;
  return null;
}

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
    const on = () => { const nr = fromHash(location.hash); if (nr && toHash(nr) !== toHash(getState().route)) actions.navigate(nr); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  // route guard (production: enforced again by RLS on every query)
  let view: Route = r;
  if (!user) view = r.name === 'login' ? r : { name: 'home' };
  else if (r.name === 'home') view = r; // the homepage is open to everyone, signed in or not
  else if (r.name === 'login' || !ALLOWED[r.name].includes(user.role)) view = home(user.role);
  if (user && 'attemptId' in view && !s.attempts[view.attemptId]) view = home(user.role);
  if (user?.role === 'learner' && 'attemptId' in view && s.attempts[view.attemptId].userId !== user.id) view = home('learner');

  const page = (() => {
    switch (view.name) {
      case 'home': return <Landing />;
      case 'login': return <Login />;
      case 'learner-home': return <LearnerHome />;
      case 'precheck': return <Precheck attemptId={view.attemptId} />;
      case 'exam': return <Exam attemptId={view.attemptId} />;
      case 'learner-done': return <Done attemptId={view.attemptId} />;
      case 'proctor-live': return <Live />;
      case 'proctor-monitor': return <Monitor attemptId={view.attemptId} />;
      case 'proctor-queue': return <Queue />;
      case 'proctor-review': return <Review attemptId={view.attemptId} />;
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
