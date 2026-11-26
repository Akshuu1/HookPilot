import http from 'node:http';

export interface ReceivedRequest {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  body: string;
  receivedAt: number;
}

export class MockReceiver {
  private server: http.Server | null = null;
  public requests: ReceivedRequest[] = [];
  public port: number;

  constructor(port = 9999) {
    this.port = port;
  }

  start(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.server = http.createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', async () => {
          const body = Buffer.concat(chunks).toString('utf8');
          const entry: ReceivedRequest = {
            method: req.method || 'GET',
            url: req.url || '/',
            headers: req.headers,
            body,
            receivedAt: Date.now(),
          };
          this.requests.push(entry);

          const url = req.url || '/';

          if (url.startsWith('/delay/')) {
            const delaySec = parseInt(url.replace('/delay/', ''), 10) || 1;
            await new Promise((r) => setTimeout(r, delaySec * 1000));
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ delayed: delaySec, ok: true }));
            return;
          }

          if (url.startsWith('/status/500')) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Internal Server Error' }));
            return;
          }

          if (url.startsWith('/status/400')) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Bad Request' }));
            return;
          }

          if (url.startsWith('/anything') || url.startsWith('/post')) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ args: {}, data: body, headers: req.headers, url }));
            return;
          }

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        });
      });

      this.server.on('error', reject);
      this.server.listen(this.port, () => resolve());
    });
  }

  stop(): Promise<void> {
    return new Promise((resolve) => {
      if (!this.server) {
        resolve();
        return;
      }
      this.server.close(() => {
        this.server = null;
        resolve();
      });
    });
  }

  clear(): void {
    this.requests = [];
  }
}
