import { useState } from 'react';
import { Link } from 'react-router-dom';
import FlowDiagram from '../components/FlowDiagram';
import type { FlowGraph } from '../components/flowGraph';
import './Landing.css';

const exampleGraph: FlowGraph = {
  partial: false,
  nodes: [
    {
      id: 0, name: 'ProjectList', layer: 'Web', path: 'src/ProjectList.tsx', fileId: 'list',
      startLine: 8, endLine: 20, inputs: '{ limit }: ListProps', output: 'JSX.Element', route: null,
      calls: [{ target: 1, label: 'GET /projects', line: 11 }],
    },
    {
      id: 1, name: 'listProjects', layer: 'API', path: 'src/routes.ts', fileId: 'routes',
      startLine: 15, endLine: 21, inputs: 'request, response', output: 'Project[]', route: 'GET /projects',
      calls: [{ target: 2, label: 'findProjects()', line: 17 }],
    },
    {
      id: 2, name: 'findProjects', layer: 'Backend', path: 'src/projects/query.ts', fileId: 'query',
      startLine: 26, endLine: 30, inputs: 'input: PageOptions', output: 'Promise<Project[]>', route: null, calls: [],
    },
    {
      id: 3, name: 'getProject', layer: 'API', path: 'src/projects/handler.ts', fileId: 'handler',
      startLine: 40, endLine: 44, inputs: 'request, response', output: 'Project or 404', route: 'GET /projects/:id',
      calls: [{ target: 4, label: 'findProject()', line: 41 }],
    },
    {
      id: 4, name: 'findProject', layer: 'Backend', path: 'src/projects/query.ts', fileId: 'query',
      startLine: 32, endLine: 36, inputs: 'id: string', output: 'Promise<Project | null>', route: null, calls: [],
    },
    {
      id: 5, name: 'ProjectDetail', layer: 'Web', path: 'src/ProjectDetail.tsx', fileId: 'detail',
      startLine: 6, endLine: 23, inputs: '{ id }: ProjectProps', output: 'JSX.Element', route: null,
      calls: [{ target: 3, label: 'GET /projects/:id', line: 10 }],
    },
  ],
};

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
          <h2 id="demo-title">Check the answer in the code.</h2>
          <p>Pick a question about the project list, then follow the citation to the line that answers it.</p>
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
        <h2 id="workflow-title">Explore your first repository</h2>
        <ol className="workflow-steps">
          <li>
            <h3>Import the code</h3>
            <p>Upload a ZIP or paste a public GitHub URL. Track indexing progress on the Projects page.</p>
          </li>
          <li>
            <h3>Trace a request</h3>
            <p>Open Flows and choose a route. Follow each call or switch branches to see what happens next.</p>
          </li>
          <li>
            <h3>Verify the details</h3>
            <p>Open the source at any step. Select a range of lines to ask a follow-up question in chat.</p>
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
          <p>With push access to an imported GitHub repository, you can review a suggested edit alongside the original lines. Approve the change to create a branch and a draft pull request.</p>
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
          <a className="ui-btn ui-btn-ghost" href="#try-it">Try a question</a>
          <a className="ui-btn ui-btn-ghost" href="#flows">Sample flow</a>
          <Link className="ui-btn ui-btn-ghost" to="/auth?mode=login">Sign in</Link>
        </nav>
      </header>
      <main id="main-content" tabIndex={-1}>
        <section className="landing-band landing-hero" aria-labelledby="landing-title">
          <div className="landing-container landing-split">
            <div className="landing-copy">
              <h1 className="app-title" id="landing-title">See where a request goes.</h1>
              <p>Trace a call from a React component to the API and database query. Ask Codebase AI how it works and open the exact lines behind the answer.</p>
              <div className="landing-actions">
                <Link className="ui-btn ui-btn-primary" to="/auth?mode=register">Create account</Link>
                <a className="ui-btn ui-btn-neutral" href="#how-it-works">How it works</a>
              </div>
            </div>
            <section id="flows" aria-label="Interactive sample project">
              <FlowDiagram graph={exampleGraph} />
            </section>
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
