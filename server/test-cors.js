import { auth } from './src/lib/auth.js';
import { toNodeHandler } from 'better-auth/node';
import http from 'http';

const server = http.createServer((req, res) => {
  console.log(req.method, req.url);
  toNodeHandler(auth)(req, res);
});

server.listen(5002, () => console.log('started'));
