import http from 'node:http';

const port = Number(process.env.PORT || 4173);

const html = `<!doctype html>
<html>
  <head><meta charset="utf-8"><title>Migrion Discover</title></head>
  <body>
    <main>
      <h1>Migrion Discover</h1>
      <p>Initial app shell only. No product features yet.</p>
    </main>
  </body>
</html>`;

http.createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(html);
}).listen(port, () => {
  console.log(`discover-web listening on http://127.0.0.1:${port}`);
});
