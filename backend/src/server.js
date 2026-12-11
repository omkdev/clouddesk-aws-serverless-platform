const http = require('http');
const fs = require('fs');
const { logger } = require('./utils/logger');

const MAX_BODY_BYTES = 20 * 1024 * 1024; // 20MB (base64 attachments up to 10MB)

function parseCookies(header) {
  const cookies = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const key = part.slice(0, idx).trim();
      const value = part.slice(idx + 1).trim();
      cookies[key] = decodeURIComponent(value);
    }
  }
  return cookies;
}

function corsHeaders(req) {
  const origin = req.headers.origin;
  const headers = {
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    Vary: 'Origin',
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
  } else {
    headers['Access-Control-Allow-Origin'] = '*';
  }
  return headers;
}

function createHttpServer(app) {
  return http.createServer((req, res) => {
    const cors = corsHeaders(req);

    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors);
      res.end();
      return;
    }

    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', async () => {
      if (tooLarge) {
        res.writeHead(413, { ...cors, 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, message: 'Request body too large' }));
        return;
      }

      let body = {};
      const raw = Buffer.concat(chunks).toString('utf8');
      if (raw.trim()) {
        try {
          body = JSON.parse(raw);
        } catch (_) {
          res.writeHead(400, { ...cors, 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, message: 'Invalid JSON body' }));
          return;
        }
      }

      const url = new URL(req.url, 'http://localhost');
      let pathname = url.pathname;
      if (pathname.startsWith('/api/')) pathname = pathname.slice(4);
      else if (pathname === '/api') pathname = '/';

      const query = {};
      for (const [k, v] of url.searchParams.entries()) query[k] = v;

      try {
        const result = await app.handle({
          method: req.method,
          path: pathname,
          query,
          headers: req.headers,
          cookies: parseCookies(req.headers.cookie),
          body,
        });

        const headers = { ...cors, ...(result.headers || {}) };

        if (result.file) {
          const { path: filePath, fileName, contentType } = result.file;
          res.writeHead(result.status || 200, {
            ...headers,
            'Content-Type': contentType || 'application/octet-stream',
            'Content-Disposition': `attachment; filename="${String(fileName).replace(/"/g, '')}"`,
          });
          fs.createReadStream(filePath).pipe(res);
          return;
        }

        if (result.bodyText !== undefined) {
          res.writeHead(result.status || 200, headers);
          res.end(result.bodyText);
          return;
        }

        res.writeHead(result.status || 200, { ...headers, 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result.body));
      } catch (error) {
        logger.error('HTTP handler error', { error: error.message });
        res.writeHead(500, { ...cors, 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, message: 'Internal server error' }));
      }
    });
  });
}

module.exports = { createHttpServer, parseCookies };
