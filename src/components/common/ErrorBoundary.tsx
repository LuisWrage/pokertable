import { Component, type ErrorInfo, type ReactNode } from 'react';
import ClubGate from '../replay/ClubGate';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';

interface Props {
  children: ReactNode;
  /** What stands there after an error, for a part the page can do without. */
  instead?: ReactNode;
}

/** A new page, so that nothing of the broken one stays. */
const toLobby = () => window.location.assign('/');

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
      <ClubGate onHome={toLobby} qa="error-gate">
        <div role="alert">
          <EmptyState
            size="page"
            mark="cards"
            title="Diese Ansicht lässt sich gerade nicht zeigen"
            action={
              <div className="ui-actions">
                <Button kind="main" size="l" onClick={() => window.location.reload()}>
                  Neu laden
                </Button>
                <Button kind="quiet" size="l" onClick={toLobby}>
                  Zur Lobby
                </Button>
              </div>
            }
          >
            Lade die Seite neu, dann geht es dort weiter, wo du warst.
          </EmptyState>
        </div>
      </ClubGate>
    );
  }
}
