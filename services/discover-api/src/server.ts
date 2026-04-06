import http from 'node:http';

const port = Number(process.env.PORT || 4174);

http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ status: 'ok', service: 'discover-api-shell' }));
    return;
  }
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ message: 'Migrion Discover API shell', features: false }));
}).listen(port, () => {
  console.log(`discover-api listening on http://127.0.0.1:${port}`);
});
