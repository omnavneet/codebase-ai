import { Link } from 'react-router-dom';
import AppHeader from '../components/AppHeader';
import { WORKSPACE_MODES } from './chat/workspaceModes';
import './Guide.css';

const steps = [
  ['Import a codebase', 'From Projects, select New project. Upload a ZIP or enter a public GitHub repository URL. You can watch indexing progress and return when the project is ready.'],
  ['Start with a question', 'Open the project and ask what a component does or how a request moves through the app. Use Deep investigate to trace a question across several files.'],
  ['Review a GitHub edit', 'Ask for replacement code in a fenced block. Open the current GitHub file, select its line range and choose Review GitHub edit. Insert a suggestion or type a replacement, then approve a new branch and draft PR. Older imports need a fresh GitHub import.'],
  ['Check the evidence', 'Select a citation to read the referenced lines. If the index has changed, use Compare versions to see the original source beside the compared version.'],
];

const shortcuts = [
  ['1–5', 'Switch between Chat, Files, Search, Analyze, and Flows'],
  ['Ctrl / ⌘ + K', 'Open semantic search'],
  ['/', 'Focus the chat composer'],
  ['Esc', 'Close the active dialog, popover, or drawer'],
];

export default function GuidePage() {
  return (
    <div className="guide-page">
      <AppHeader />
      <main className="app-content guide-main" id="main-content" tabIndex={-1}>
        <section className="app-hero guide-hero" aria-labelledby="guide-title">
          <div className="app-hero-copy view-enter">
            <h1 className="app-title" id="guide-title">From repo to answer.</h1>
            <p>Get your first codebase indexed, find the right tool, and verify what you learn against the source.</p>
            <Link className="ui-btn ui-btn-primary" to="/dashboard">Go to projects <span aria-hidden="true">→</span></Link>
          </div>
        </section>
        <div className="guide-layout">
          <nav className="guide-index" aria-label="On this page">
            <a href="#getting-started">Getting started</a>
            <a href="#tools">Workspace tools</a>
            <a href="#shortcuts">Keyboard shortcuts</a>
          </nav>
          <div className="guide-sections">
            <section id="getting-started">
              <h2>Getting started</h2>
              <ol className="guide-steps">
                {steps.map(([title, description]) => (
                  <li key={title}><h3>{title}</h3><p>{description}</p></li>
                ))}
              </ol>
            </section>
            <section id="tools">
              <h2>Workspace tools</h2>
              <div className="guide-tools">
                {(['files', 'search', 'analyze', 'flows'] as const).map(mode => {
                  const { title, icon, description } = WORKSPACE_MODES[mode];
                  return (
                    <article key={mode} className="ui-card">
                      <span className="workspace-mode-icon">{icon}</span>
                      <h3>{title}</h3>
                      <p>{description}</p>
                    </article>
                  );
                })}
              </div>
              <details className="guide-detail">
                <summary>How do I ask about specific lines?</summary>
                <p>Open a file in Files. In the source preview, choose the start and end lines, then select Attach to chat. Send your question with the attachment.</p>
              </details>
              <details className="guide-detail">
                <summary>How do I refresh an index?</summary>
                <p>On Projects, select Re-index beside a ready project and choose its source. You can keep using the published index while the new import runs.</p>
              </details>
            </section>
            <section id="shortcuts">
              <h2>Keyboard shortcuts</h2>
              <dl className="guide-shortcuts ui-card">
                {shortcuts.map(([keys, action]) => (
                  <div key={keys}><dt><kbd className="ui-kbd">{keys}</kbd></dt><dd>{action}</dd></div>
                ))}
              </dl>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
