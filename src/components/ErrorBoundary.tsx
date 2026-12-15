import { Component, type ErrorInfo, type ReactNode } from 'react';
import { actions } from '../lib/store';

/**
 * Catches any error while drawing a page, so the app shows a way back instead of a blank white screen.
 * Exam answers are saved on every click, so reloading resumes where the learner was.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('Techademy page error:', error, info.componentStack); }
  componentDidUpdate(prev: { resetKey?: string }) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const btn = 'rounded-lg px-4 py-2 text-[14px] font-semibold';
    return (
      <div role="alert" className="grid min-h-screen place-items-center bg-[#f4f6f9] p-6">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-card ring-1 ring-ink-200">
          <h1 className="text-lg font-semibold text-ink-900">Something went wrong on this screen</h1>
          <p className="mt-2 text-[14px] leading-relaxed text-ink-600">Your answers are saved after every click. Try again to carry on where you were.</p>
          <pre className="mt-3 max-h-28 overflow-auto rounded-lg bg-ink-50 p-2 text-[11.5px] text-ink-600">{String(error.message || error)}</pre>
          <div className="mt-5 flex flex-wrap gap-2">
            <button className={`${btn} bg-brand-600 text-white hover:bg-brand-700`} onClick={() => this.setState({ error: null })}>Try again</button>
            <button className={`${btn} text-ink-700 ring-1 ring-ink-200 hover:bg-ink-50`} onClick={() => location.reload()}>Reload page</button>
            <button className={`${btn} text-ink-500 hover:text-ink-800`} onClick={() => { this.setState({ error: null }); actions.navigate({ name: 'home' }); }}>Go to homepage</button>
          </div>
        </div>
      </div>
    );
  }
}
