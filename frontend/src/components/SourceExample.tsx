export default function SourceExample() {
  return (
    <figure className="source-example" aria-label="Example of an answer linked to an indexed source file">
      <div className="source-example-tab"><span aria-hidden="true">{'</>'}</span> routes.ts</div>
      <div className="source-example-code">
        <div><span aria-hidden="true">12</span><code>const router = createRouter();</code></div>
        <div><span aria-hidden="true">13</span><code>router.get('/projects', listProjects);</code></div>
        <div><span aria-hidden="true">14</span><code>export default router;</code></div>
      </div>
      <figcaption className="source-example-answer">
        <strong>Where are projects listed?</strong>
        <p>The GET /projects route calls listProjects.</p>
        <code>routes.ts · line 13</code>
      </figcaption>
    </figure>
  );
}
