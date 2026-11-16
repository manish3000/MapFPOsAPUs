import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import './index.css'
import './analytics.css'

document.title = 'CG FPO & APU Mapping Dashboard'

class AppErrorBoundary extends React.Component<React.PropsWithChildren, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Dashboard failed to render', error, info.componentStack)
  }

  render() {
    if (this.state.error) {
      return (
        <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: '#f8fafc', color: '#0f172a', fontFamily: 'system-ui, sans-serif' }}>
          <section role="alert" style={{ width: 'min(100%, 560px)', padding: 24, border: '1px solid #cbd5e1', borderRadius: 14, background: '#fff', boxShadow: '0 8px 24px rgba(15, 23, 42, .08)' }}>
            <h1 style={{ margin: '0 0 8px', fontSize: 20 }}>Dashboard could not load</h1>
            <p style={{ margin: '0 0 16px', color: '#475569' }}>A display error interrupted the map. Reload the page to try again.</p>
            <button type="button" onClick={() => window.location.reload()} style={{ padding: '9px 14px', border: 0, borderRadius: 8, background: '#166534', color: '#fff', fontWeight: 600, cursor: 'pointer' }}>
              Reload dashboard
            </button>
            <details style={{ marginTop: 16, color: '#64748b', fontSize: 12 }}>
              <summary>Error details</summary>
              <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{this.state.error.message}</pre>
            </details>
          </section>
        </main>
      )
    }
    return this.props.children
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </AppErrorBoundary>
  </React.StrictMode>,
)
