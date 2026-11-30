const http = require('http');
const os = require('os');
http.createServer((req, res) => {
  if (req.url === '/health') return res.end('OK');
  const end = Date.now() + 10;   // simulasi proses 10 ms
  while (Date.now() < end) {}
  res.end(`Dilayani oleh: ${os.hostname()}\n`);
}).listen(3000);