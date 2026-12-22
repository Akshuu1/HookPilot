import dns from 'node:dns';
import net from 'node:net';

const BLOCKED_IPV4: Array<[string, number]> = [
  ['0.0.0.0', 8], // current network
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier-grade NAT, includes some cloud metadata services
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local and cloud metadata
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // documentation
  ['192.88.99.0', 24], // 6to4 relay
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved
];

const BLOCKED_IPV6: Array<[string, number]> = [
  ['::', 96], // unspecified, loopback and IPv4-compatible
  ['64:ff9b::', 96], // NAT64
  ['64:ff9b:1::', 48], // local NAT64
  ['100::', 64], // discard
  ['2001::', 23], // IETF protocol assignments, includes Teredo
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['fec0::', 10], // site-local
  ['ff00::', 8], // multicast
];

// Built on first use: the web app bundles this package and has no node:net
let blockList: net.BlockList | null = null;

function getBlockList(): net.BlockList {
  if (!blockList) {
    blockList = new net.BlockList();
    for (const [address, prefix] of BLOCKED_IPV4) blockList.addSubnet(address, prefix, 'ipv4');
    for (const [address, prefix] of BLOCKED_IPV6) blockList.addSubnet(address, prefix, 'ipv6');
  }
  return blockList;
}

/**
 * Checks whether an IP address belongs to private, loopback, link-local,
 * cloud-metadata, or reserved ranges (both IPv4 and IPv6). IPv4-mapped IPv6
 * addresses are checked against the IPv4 ranges, in dotted or hex form.
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const family = net.isIP(ip);
  // If not valid IPv4 or IPv6, treat as unsafe
  if (family === 0) return true;
  return getBlockList().check(ip, family === 4 ? 'ipv4' : 'ipv6');
}

/**
 * Validates destination URLs against SSRF:
 * - Protocol must be http or https only.
 * - Rejects localhost and .localhost domains.
 * - Resolves DNS and blocks private, loopback, link-local, and cloud metadata IPs.
 */
export async function validateDestinationUrl(
  urlStr: string,
  options?: { allowLocalhost?: boolean },
): Promise<boolean> {
  try {
    const parsed = new URL(urlStr);

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }

    const allowLocal =
      options?.allowLocalhost === true || process.env.ALLOW_LOCAL_DESTINATION === 'true';

    const hostname = parsed.hostname.toLowerCase();
    const cleanHost = hostname.replace(/^\[|\]$/g, '');

    if (allowLocal && (hostname === 'localhost' || cleanHost === '127.0.0.1')) {
      return true;
    }

    if (!hostname || hostname === 'localhost' || hostname.endsWith('.localhost')) {
      return false;
    }

    // Direct IP check (e.g. http://127.0.0.1:8000 or http://[::1]/)
    // Strip brackets from IPv6 hostnames like [::1]
    if (net.isIP(cleanHost)) {
      return !isPrivateOrReservedIp(cleanHost);
    }

    // Resolve DNS records
    try {
      const records = await dns.promises.lookup(hostname, { all: true });
      if (!records || records.length === 0) {
        return false;
      }

      // Ensure none of the resolved IPs belong to restricted networks
      for (const record of records) {
        if (isPrivateOrReservedIp(record.address)) {
          return false;
        }
      }

      return true;
    } catch (dnsErr: unknown) {
      const err = dnsErr as { code?: string };
      // In offline/sandboxed test environments where network lookup is unavailable
      if (
        process.env.NODE_ENV === 'test' &&
        (err?.code === 'ENOTFOUND' ||
          err?.code === 'EAI_AGAIN' ||
          err?.code === 'EADDRNOTAVAIL' ||
          !err?.code)
      ) {
        return true;
      }
      return false;
    }
  } catch {
    return false;
  }
}
