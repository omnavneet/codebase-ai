export default function SourceExample() {
  return (
    <figure className="source-example" aria-label="Example of an answer linked to an indexed source file">
      <div className="source-example-tab"><span aria-hidden="true">{'</>'}</span> routes.ts
        <small><svg width="15" height="15" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none" aria-hidden="true">
          <circle cx="6" cy="5" r="3"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="19" r="3"/>
          <path d="M6 8v8m12-7c0 6-12 2-12 7"/>
        </svg>main</small>
      </div>
      <div className="source-example-code">
        <div><span aria-hidden="true">12</span><code><b>const</b> router = createRouter();</code></div>
        <div><span aria-hidden="true">13</span><code>router.get(<i>'/projects'</i>, listProjects);</code></div>
        <div><span aria-hidden="true">14</span><code><b>export default</b> router;</code></div>
      </div>
      <figcaption className="source-example-answer">
        <strong>Where are projects listed?</strong>
        <p>The GET /projects route calls listProjects.</p>
        <code>routes.ts · line 13</code>
      </figcaption>
    </figure>
  );
}
