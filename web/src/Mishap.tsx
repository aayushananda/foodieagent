import { Component, type ReactNode } from 'react';

/** Stands in for the table when the page itself breaks. Orders live on the server, so starting again loses none of them. */
export class Mishap extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  override render() {
    if (!this.state.broken) return this.props.children;
    return (
      <div className="tw-root">
        <main
          className="tw"
          role="alert"
          style={{ boxSizing: 'border-box', width: '100%', height: '100%', padding: 'clamp(84px, 19vh, 160px) clamp(20px, 4vw, 40px)', background: '#ffc02e' }}
        >
          <h1 style={{ fontWeight: 800, fontSize: 'clamp(40px, 8vw, 88px)', letterSpacing: '-.035em', lineHeight: 0.95 }}>Something broke</h1>
          <p style={{ maxWidth: 420, margin: '20px 0 26px', fontWeight: 540, fontSize: 19 }}>
            This page stopped working. Your order and your bill are safe, so nothing is lost.
          </p>
          <button type="button" className="tw-go" onClick={() => location.reload()}>
            Start again
          </button>
        </main>
      </div>
    );
  }
}
