import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/imbue/opsz.css';
import './app.css';
import { createRoot } from 'react-dom/client';
import { Component, type ReactNode } from 'react';
import { App } from './App';

/** A fault in the page must not leave a blank screen that looks like missing data. */
class Guard extends Component<{ children: ReactNode }> {
  override state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  override render() {
    return this.state.broken ? <div className="halt" role="alert"><h1>This page stopped working</h1><p>The fault is in the page, not in the record. Nothing that was collected is affected.</p><button type="button" className="go" onClick={() => location.reload()}>Load the page again</button></div> : this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(<Guard><App /></Guard>);
