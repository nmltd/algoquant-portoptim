import {Component, type ErrorInfo, type ReactNode} from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  failed: boolean;
}

/**
 * Catches an error thrown while a page renders, so the visitor gets a way to recover instead of a blank
 * screen. Give it a new `key` on each navigation so the next page starts clean.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = {failed: false};

  static getDerivedStateFromError(): State {
    return {failed: true};
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <main>
      <section className="card error-page" role="alert">
        <h1>Something went wrong</h1>
        <p>Reload the page to continue. Saved reports are not affected.</p>
        <button type="button" className="btn primary" onClick={() => window.location.reload()}>Reload</button>
      </section>
    </main>;
  }
}
