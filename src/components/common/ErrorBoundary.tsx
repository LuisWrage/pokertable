import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  /** What stands there after an error, for a part the page can do without. */
  instead?: ReactNode;
}

/** Catches an error while drawing, so the player gets a way on instead of an empty page. */
export default class ErrorBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[app] drawing failed', error, info.componentStack);
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.instead !== undefined) return this.props.instead;
    return (
      <div className="hud-center-note">
        <div className="hud-gate" role="alert" data-qa="error-gate">
          <p className="hud-note hud-note--lg">Da ist etwas schiefgegangen. Lade die Seite neu, dann geht es weiter.</p>
          <div className="hud-btn-row">
            <button type="button" className="hud-btn hud-btn--call" onClick={() => window.location.reload()}>
              Neu laden
            </button>
            <button type="button" className="hud-btn hud-btn--quiet" onClick={() => window.location.assign('/')}>
              Zur Lobby
            </button>
          </div>
        </div>
      </div>
    );
  }
}
