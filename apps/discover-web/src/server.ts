import http, { type IncomingMessage, type ServerResponse } from 'node:http';

const port = Number(process.env.PORT || 4173);
const apiBase = process.env.DISCOVER_API_URL || 'http://127.0.0.1:4174';

interface ServiceSummary {
  name: string;
  endpointCount: number;
  score: number;
  envOnlyProd: boolean;
  missingOwnerTeamCount: number;
  ownerTeams: string[];
  endpoints: Array<{ method: string; path: string }>;
}

async function fetchJson<T>(url: string): Promise<T> {
  const { default: https } = await import('node:https');
  const { default: http } = await import('node:http');
  const mod = url.startsWith('https') ? https : http;
  return new Promise((resolve, reject) => {
    mod.get(url, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as T);
        } catch (e) {
          reject(e);
        }
      });
    }).on('error', reject);
  });
}

function html(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escHtml(title)} — Migrion Discover</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body { font-family: system-ui, sans-serif; margin: 0; background: #f8f9fa; color: #1a1a1a; }
    header { background: #1a1a2e; color: #fff; padding: 1rem 2rem; }
    header h1 { margin: 0; font-size: 1.25rem; }
    header a { color: #7eb5f4; text-decoration: none; }
    main { max-width: 1100px; margin: 2rem auto; padding: 0 1.5rem; }
    h2 { font-size: 1.5rem; margin-bottom: 1rem; }
    .hint { color: #666; font-size: 0.9rem; margin-bottom: 1.5rem; }
    table { width: 100%; border-collapse: collapse; background: #fff; border-radius: 8px; overflow: hidden; box-shadow: 0 1px 4px rgba(0,0,0,0.1); }
    th { background: #f0f0f0; text-align: left; padding: 0.75rem 1rem; font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.05em; }
    td { padding: 0.75rem 1rem; border-top: 1px solid #eee; vertical-align: top; }
    tr:hover td { background: #f9f9ff; }
    a { color: #2563eb; text-decoration: none; }
    a:hover { text-decoration: underline; }
    .badge { display: inline-block; padding: 0.2em 0.5em; border-radius: 4px; font-size: 0.78rem; font-weight: 600; }
    .badge-warn { background: #fff3cd; color: #856404; }
    .badge-danger { background: #f8d7da; color: #721c24; }
    .badge-ok { background: #d1e7dd; color: #0f5132; }
    .score { font-weight: 700; font-size: 1.1rem; }
    .score-high { color: #dc3545; }
    .score-mid { color: #fd7e14; }
    .score-low { color: #198754; }
    .endpoint-list { margin: 0; padding: 0; list-style: none; }
    .endpoint-list li { font-family: monospace; font-size: 0.85rem; padding: 0.2rem 0; }
    .method { display: inline-block; width: 4.5rem; font-weight: 700; font-size: 0.78rem; }
    .method-get { color: #198754; }
    .method-post { color: #0d6efd; }
    .method-put { color: #fd7e14; }
    .method-patch { color: #6610f2; }
    .method-delete { color: #dc3545; }
    .empty { text-align: center; padding: 3rem; color: #666; }
    .factor { font-size: 0.8rem; color: #666; margin-top: 0.2rem; }
    .detail-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1.5rem; }
    .card { background: #fff; border-radius: 8px; padding: 1.25rem 1.5rem; box-shadow: 0 1px 4px rgba(0,0,0,0.1); }
    .card h3 { margin-top: 0; font-size: 1rem; border-bottom: 1px solid #eee; padding-bottom: 0.5rem; }
    .stat { font-size: 2rem; font-weight: 700; }
    .nav { margin-bottom: 1.5rem; }
    .nav a { color: #2563eb; }
  </style>
</head>
<body>
  <header>
    <h1><a href="/">Migrion Discover</a></h1>
  </header>
  <main>${body}</main>
</body>
</html>`;
}

function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function scoreClass(score: number): string {
  if (score >= 20) return 'score-high';
  if (score >= 10) return 'score-mid';
  return 'score-low';
}

function methodClass(method: string): string {
  return `method-${method.toLowerCase()}`;
}

async function renderServiceList(workspaceId: string): Promise<string> {
  let services: ServiceSummary[] = [];
  let error = '';

  try {
    const data = await fetchJson<{ services: ServiceSummary[] }>(`${apiBase}/services/${encodeURIComponent(workspaceId)}`);
    services = data.services;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  if (error) {
    return html('Service Map', `
      <h2>Service Map — ${escHtml(workspaceId)}</h2>
      <div class="empty">
        <p>Could not connect to discover-api: <code>${escHtml(error)}</code></p>
        <p>Make sure <code>discover-api</code> is running on <code>${escHtml(apiBase)}</code>.</p>
      </div>`);
  }

  if (services.length === 0) {
    return html('Service Map', `
      <h2>Service Map — ${escHtml(workspaceId)}</h2>
      <div class="empty">
        <p>No services found for workspace <strong>${escHtml(workspaceId)}</strong>.</p>
        <p>Upload a CSV via <code>POST ${escHtml(apiBase)}/ingest/csv</code> with header <code>x-workspace-id: ${escHtml(workspaceId)}</code>.</p>
      </div>`);
  }

  const rows = services.map((svc) => {
    const scoreHtml = `<span class="score ${scoreClass(svc.score)}">${svc.score}</span>`;
    const envBadge = svc.envOnlyProd
      ? `<span class="badge badge-warn">prod only</span>`
      : `<span class="badge badge-ok">multi-env</span>`;
    const ownerBadge = svc.missingOwnerTeamCount > 0
      ? `<span class="badge badge-danger">${svc.missingOwnerTeamCount} unowned</span>`
      : `<span class="badge badge-ok">owned</span>`;
    return `<tr>
      <td><a href="/${encodeURIComponent(workspaceId)}/services/${encodeURIComponent(svc.name)}">${escHtml(svc.name)}</a></td>
      <td>${scoreHtml}<div class="factor">${svc.endpointCount} ep · ${ownerBadge} · ${envBadge}</div></td>
      <td>${svc.endpointCount}</td>
      <td>${svc.ownerTeams.length > 0 ? svc.ownerTeams.map(escHtml).join(', ') : '<em>none</em>'}</td>
    </tr>`;
  }).join('');

  return html('Service Map', `
    <h2>Service Map — ${escHtml(workspaceId)}</h2>
    <p class="hint">${services.length} service${services.length !== 1 ? 's' : ''} · ranked by migration complexity score (higher = more complex)</p>
    <table>
      <thead>
        <tr>
          <th>Service</th>
          <th>Score</th>
          <th>Endpoints</th>
          <th>Owner Teams</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`);
}

async function renderServiceDetail(workspaceId: string, serviceName: string): Promise<string> {
  let services: ServiceSummary[] = [];
  let error = '';

  try {
    const data = await fetchJson<{ services: ServiceSummary[] }>(`${apiBase}/services/${encodeURIComponent(workspaceId)}`);
    services = data.services;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  if (error) {
    return html(serviceName, `
      <div class="nav"><a href="/${encodeURIComponent(workspaceId)}">← Back to service list</a></div>
      <div class="empty"><p>Could not connect to discover-api: <code>${escHtml(error)}</code></p></div>`);
  }

  const svc = services.find((s) => s.name === serviceName);
  if (!svc) {
    return html(serviceName, `
      <div class="nav"><a href="/${encodeURIComponent(workspaceId)}">← Back to service list</a></div>
      <div class="empty"><p>Service <strong>${escHtml(serviceName)}</strong> not found in workspace <strong>${escHtml(workspaceId)}</strong>.</p></div>`);
  }

  const endpointItems = svc.endpoints
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((e) => `<li><span class="method ${methodClass(e.method)}">${escHtml(e.method)}</span> ${escHtml(e.path)}</li>`)
    .join('');

  const scoreCls = scoreClass(svc.score);

  return html(svc.name, `
    <div class="nav"><a href="/${encodeURIComponent(workspaceId)}">← Back to service list</a></div>
    <h2>${escHtml(svc.name)}</h2>
    <div class="detail-grid">
      <div class="card">
        <h3>Score</h3>
        <div class="stat ${scoreCls}">${svc.score}</div>
        <div class="factor">Higher score = higher migration complexity</div>
      </div>
      <div class="card">
        <h3>Factors</h3>
        <ul>
          <li>Endpoints: <strong>${svc.endpointCount}</strong></li>
          <li>Missing owner records: <strong>${svc.missingOwnerTeamCount}</strong> (×5 each)</li>
          <li>Prod-only environments: <strong>${svc.envOnlyProd ? 'Yes (+10)' : 'No'}</strong></li>
        </ul>
      </div>
      <div class="card">
        <h3>Owner Teams</h3>
        ${svc.ownerTeams.length > 0
          ? `<ul>${svc.ownerTeams.map((t) => `<li>${escHtml(t)}</li>`).join('')}</ul>`
          : '<p><em>No owner team signals found.</em></p>'}
      </div>
      <div class="card">
        <h3>Dependencies</h3>
        <p><em>Dependency data will be available after repo analysis.</em></p>
      </div>
    </div>
    <div class="card" style="margin-top:1.5rem">
      <h3>Endpoints (${svc.endpointCount})</h3>
      <ul class="endpoint-list">${endpointItems}</ul>
    </div>`);
}

function renderHome(): string {
  return html('Home', `
    <h2>Migrion Discover</h2>
    <p class="hint">Understand your service landscape before a migration.</p>
    <div class="card" style="max-width:500px">
      <h3>View a workspace</h3>
      <form method="GET" action="/go">
        <label for="ws">Workspace ID</label><br>
        <input id="ws" name="workspaceId" type="text" placeholder="e.g. my-team-workspace" style="width:100%;padding:0.5rem;margin:0.5rem 0 1rem;border:1px solid #ccc;border-radius:4px;font-size:1rem">
        <button type="submit" style="padding:0.5rem 1.25rem;background:#2563eb;color:#fff;border:none;border-radius:4px;font-size:1rem;cursor:pointer">View Services</button>
      </form>
    </div>`);
}

const server = http.createServer(async (req: IncomingMessage, res: ServerResponse) => {
  const url = req.url ?? '/';
  const parts = url.split('?')[0].split('/').filter(Boolean);

  let body: string;

  try {
    // /go?workspaceId=X redirect
    if (url.startsWith('/go') && req.method === 'GET') {
      const qs = new URLSearchParams(url.includes('?') ? url.split('?')[1] : '');
      const ws = qs.get('workspaceId')?.trim();
      if (ws) {
        res.writeHead(302, { location: `/${encodeURIComponent(ws)}` });
        res.end();
        return;
      }
      body = renderHome();
    } else if (parts.length === 0) {
      body = renderHome();
    } else if (parts.length === 1) {
      // /:workspaceId
      body = await renderServiceList(decodeURIComponent(parts[0]));
    } else if (parts.length === 3 && parts[1] === 'services') {
      // /:workspaceId/services/:serviceName
      body = await renderServiceDetail(decodeURIComponent(parts[0]), decodeURIComponent(parts[2]));
    } else {
      body = html('Not Found', '<div class="empty"><p>Page not found.</p></div>');
    }
  } catch (e) {
    body = html('Error', `<div class="empty"><p>Server error: ${escHtml(e instanceof Error ? e.message : String(e))}</p></div>`);
  }

  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(body);
});

server.listen(port, () => {
  console.log(`discover-web listening on http://127.0.0.1:${port}`);
});
