import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net, { type LookupFunction } from 'node:net';
import { isPrivateOrReservedIp } from '@hookpilot/shared';

const MAX_RESPONSE_BYTES = 8192;
const BLOCKED_MESSAGE = 'SSRF guard: Destination URL resolves to forbidden address';

export interface OutboundResponse {
  ok: boolean;
  status: number;
  headers: Map<string, string>;
  text: () => Promise<string>;
}

export interface OutboundInit {
  headers: Record<string, string>;
  body: string | Buffer;
  signal: AbortSignal;
}

// Checks the address the socket will actually connect to, which defeats DNS rebinding
const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '', 0);
    const first = addresses[0];
    if (!first || addresses.some((a) => isPrivateOrReservedIp(a.address))) {
      return callback(new Error(BLOCKED_MESSAGE), '', 0);
    }
    if (options.all) return callback(null, addresses);
    callback(null, first.address, first.family);
  });
};

/**
 * POSTs to a user-supplied URL. Redirects are never followed, every connection is
 * checked against the SSRF block list, and only the start of the response is read.
 */
function post(urlStr: string, init: OutboundInit): Promise<OutboundResponse> {
  return new Promise((resolve, reject) => {
    const url = new URL(urlStr);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      reject(new Error(BLOCKED_MESSAGE));
      return;
    }

    const host = url.hostname.replace(/^\[|\]$/g, '');
    const allowLocal =
      process.env.ALLOW_LOCAL_DESTINATION === 'true' &&
      (host === 'localhost' || host === '127.0.0.1');
    // IP literals never reach the lookup hook
    if (!allowLocal && net.isIP(host) && isPrivateOrReservedIp(host)) {
      reject(new Error(BLOCKED_MESSAGE));
      return;
    }

    const headers: Record<string, string> = { ...init.headers };
    delete headers['accept-encoding']; // the response snippet must stay readable
    delete headers['expect'];
    headers['content-length'] = String(Buffer.byteLength(init.body));

    const client = url.protocol === 'https:' ? https : http;
    const req = client.request(
      url,
      {
        method: 'POST',
        headers,
        signal: init.signal,
        agent: false, // a fresh, checked connection for every delivery
        ...(allowLocal ? {} : { lookup: guardedLookup }),
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        const finish = () => {
          const status = res.statusCode ?? 0;
          const responseHeaders = new Map<string, string>();
          for (const [key, value] of Object.entries(res.headers)) {
            if (value === undefined) continue;
            responseHeaders.set(key, Array.isArray(value) ? value.join(', ') : value);
          }
          resolve({
            ok: status >= 200 && status < 300,
            status,
            headers: responseHeaders,
            text: async () => Buffer.concat(chunks).toString('utf8'),
          });
        };

        res.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
          size += chunk.length;
          if (size >= MAX_RESPONSE_BYTES) {
            finish();
            res.destroy();
          }
        });
        res.on('end', finish);
        res.on('error', finish);
        res.on('close', finish);
      },
    );

    req.on('error', reject);
    req.end(init.body);
  });
}

export const outbound = { post };
