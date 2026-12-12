import { useState } from 'react';
import { Link } from 'react-router-dom';
import SourceExample from '../components/SourceExample';
import './Landing.css';

const sampleQuestions = [
  {
    label: 'Trace a request',
    question: 'Where are projects listed?',
    answer: 'The GET /projects route calls listProjects.',
    file: 'src/routes.ts',
    line: 13,
    code: [
      'const router = createRouter();',
      "router.get('/projects', listProjects);",
      'export default router;',
    ],
  },
  {
    label: 'Find a rule',
    question: 'How many projects can I fetch at once?',
    answer: 'The project query defaults to 20 results and caps each page at 100.',
    file: 'src/projects/query.ts',
    line: 28,
    code: [
      'const limit = input.limit ?? 20;',
      'const pageSize = Math.min(limit, 100);',
      'return projects.findMany({ take: pageSize });',
    ],
  },
  {
    label: 'Explain a failure',
    question: 'Why did my request return a 404?',
    answer: 'The handler returns 404 when the requested project cannot be found.',
    file: 'src/projects/handler.ts',
    line: 42,
    code: [
      'const project = await findProject(id);',
      'if (!project) return response.sendStatus(404);',
      'return response.json(project);',
    ],
  },
];

function LandingDemo() {
  const [questionIndex, setQuestionIndex] = useState(0);
  const sample = sampleQuestions[questionIndex];

  return (
    <section className="landing-band landing-demo" id="try-it" aria-labelledby="demo-title">
      <div className="landing-container landing-split">
        <div className="landing-copy">
          <h2 id="demo-title">Ask the questions you’d ask a teammate.</h2>
          <p>Try a question from this sample repository and see how a citation leads back to the code.</p>
          <fieldset className="demo-choices">
            <legend className="sr-only">Choose a sample question</legend>
            {sampleQuestions.map((item, index) => (
              <label key={item.label} className="demo-choice">
                <input type="radio" name="sample-question" checked={index === questionIndex}
                  onChange={() => setQuestionIndex(index)} />
                {item.label}
              </label>
            ))}
          </fieldset>
        </div>
        <figure className="demo-window" aria-label="Sample answer and cited source">
          <figcaption className="demo-answer">
            <p className="demo-question">{sample.question}</p>
            <p role="status">{sample.answer}</p>
            <a className="demo-citation" href="#demo-source">{sample.file}:{sample.line}</a>
          </figcaption>
          <div key={sample.file} className="demo-source" id="demo-source" tabIndex={-1} role="region" aria-label={`Source at ${sample.file}, line ${sample.line}`}>
            <div className="demo-source-path">{sample.file}</div>
            {sample.code.map((line, index) => (
              <div className={index === 1 ? 'demo-line demo-line-cited' : 'demo-line'} key={line}>
                <span aria-hidden="true">{sample.line + index - 1}</span>
                <code>{line}</code>
              </div>
            ))}
          </div>
        </figure>
      </div>
    </section>
  );
}

function LandingWorkflow() {
  return (
    <section className="landing-band landing-workflow" id="how-it-works" aria-labelledby="workflow-title">
      <div className="landing-container">
        <h2 id="workflow-title">From repository to first answer.</h2>
        <ol className="workflow-steps">
          <li>
            <div className="workflow-visual workflow-import" aria-hidden="true">
              <span className="workflow-file">ZIP</span>
              <span className="workflow-import-link">public GitHub repo</span>
            </div>
            <div className="workflow-description">
              <h3>Import your code</h3>
              <p>Upload a ZIP or paste a public GitHub repository URL.</p>
            </div>
          </li>
          <li>
            <div className="workflow-visual workflow-index" aria-hidden="true">
              <div><span className="ui-dot" /> Source indexed</div>
              <div className="workflow-tree"><span>src/</span><span>routes.ts</span><span>projects/</span></div>
            </div>
            <div className="workflow-description">
              <h3>Wait for the index</h3>
              <p>Follow indexing progress from Projects and open your repo when it’s ready.</p>
            </div>
          </li>
          <li>
            <div className="workflow-visual workflow-ask" aria-hidden="true">
              <span>Where is the project list?</span>
              <code>routes.ts:13</code>
            </div>
            <div className="workflow-description">
              <h3>Ask and verify</h3>
              <p>Ask how the code works, then open a citation to see the lines behind it.</p>
            </div>
          </li>
        </ol>
      </div>
    </section>
  );
}

function LandingComparison() {
  return (
    <section className="landing-band landing-comparison" aria-labelledby="comparison-title">
      <div className="landing-container landing-split">
        <div className="landing-copy">
          <h2 id="comparison-title">From a cited line to a draft PR.</h2>
          <p>Select lines in an imported GitHub file and review a replacement from chat. You approve the commit before it goes to a new branch.</p>
        </div>
        <figure className="comparison-window" aria-label="Example of a cited version compared with a proposed edit">
          <figcaption>src/routes.ts</figcaption>
          <div className="comparison-versions">
            <div>
              <h3>Cited version</h3>
              <code><span aria-hidden="true">−</span><del>router.get('/projects', listProjects);</del></code>
            </div>
            <div>
              <h3>Proposed edit</h3>
              <code><span aria-hidden="true">+</span><ins>router.get('/projects', listVisibleProjects);</ins></code>
            </div>
          </div>
        </figure>
      </div>
    </section>
  );
}

export default function LandingPage() {
  return (
    <div className="landing-page">
      <header className="landing-header landing-container">
        <div className="brand-lockup" translate="no">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="m8 6-6 6 6 6m8-12 6 6-6 6m-3-15-2 18" />
            </svg>
          </span>
          Codebase AI
        </div>
        <nav className="landing-nav" aria-label="Main navigation">
          <a className="ui-btn ui-btn-ghost" href="#how-it-works">How it works</a>
          <Link className="ui-btn ui-btn-ghost" to="/auth?mode=login">Sign in</Link>
        </nav>
      </header>
      <main id="main-content" tabIndex={-1}>
        <section className="landing-band landing-hero" aria-labelledby="landing-title">
          <div className="landing-container landing-split">
            <div className="landing-copy">
              <h1 className="app-title" id="landing-title">Ask your codebase.</h1>
              <p>Trace an answer to the exact lines of code. Review a suggested edit and open a draft pull request on GitHub.</p>
              <div className="landing-actions">
                <Link className="ui-btn ui-btn-primary" to="/auth?mode=register">Create account</Link>
                <a className="ui-btn ui-btn-neutral" href="#try-it">Try the demo</a>
              </div>
            </div>
            <div className="landing-example">
              <svg className="landing-branches" viewBox="0 0 560 430" fill="none" aria-hidden="true">
                <path d="M48 0v430M512 0v430M0 60h560M0 370h560"/>
                <path d="M0 108h87c48 0 42-68 94-68h269c40 0 62 22 62 62v221c0 40-22 67-62 67H178c-48 0-49-52-93-52H0"/>
                <circle cx="220" cy="40" r="7"/><circle cx="396" cy="40" r="7"/>
                <circle cx="326" cy="390" r="7"/><circle cx="183" cy="390" r="7"/>
              </svg>
              <SourceExample />
            </div>
          </div>
        </section>
        <LandingWorkflow />
        <LandingDemo />
        <LandingComparison />
        <section className="landing-band landing-cta" aria-labelledby="landing-cta-title">
          <div className="landing-container">
            <h2 id="landing-cta-title">Start with a repo you’re curious about.</h2>
            <Link className="ui-btn ui-btn-primary" to="/auth?mode=register">Create account</Link>
          </div>
        </section>
      </main>
    </div>
  );
}
