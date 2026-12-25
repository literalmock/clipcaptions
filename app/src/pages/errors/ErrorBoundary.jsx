// Catches a crash anywhere in the app and shows a recovery screen instead of a
// blank page. React only supports this as a class component.
import { Component } from 'react';
import ErrorScreen from './ErrorScreen';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('App crashed:', error, info?.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <ErrorScreen
        code="500"
        title="Something went wrong on our side"
        message="This screen crashed. Your projects are safe. Reload to try again."
        actions={(
          <>
            <button type="button" className="ui-btn ui-btn--primary ui-btn--lg" onClick={() => window.location.reload()}>Reload</button>
            <a href="/dashboard" className="ui-btn ui-btn--secondary ui-btn--lg">Go to your projects</a>
          </>
        )}
      />
    );
  }
}
