// Whether an address is Cloudflare's, for Check DNS (decision 0012, M21): a
// domain whose every address is one of these is behind Cloudflare's proxy.
// Pinned here, never fetched: Check DNS calls nothing but the domain itself.
import { BlockList, isIP } from 'node:net';

/**
 * Cloudflare's published ranges as of 2026-12-14 (decision 0012), from
 * https://www.cloudflare.com/ips-v4 and https://www.cloudflare.com/ips-v6.
 * Copied from T-104's task, not fetched: update both lists together.
 */
export const CLOUDFLARE_IPV4 = [
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22',
];
export const CLOUDFLARE_IPV6 = [
  '2400:cb00::/32',
  '2606:4700::/32',
  '2803:f800::/32',
  '2405:b500::/32',
  '2405:8100::/32',
  '2a06:98c0::/29',
  '2c0f:f248::/32',
];

const ranges = new BlockList();
for (const [list, family] of [
  [CLOUDFLARE_IPV4, 'ipv4'],
  [CLOUDFLARE_IPV6, 'ipv6'],
] as const)
  for (const range of list) {
    const [network, prefix] = range.split('/');
    ranges.addSubnet(network, Number(prefix), family);
  }

/** One of Cloudflare's addresses; an IPv4 one also as `::ffff:a.b.c.d`. */
export function isCloudflareAddress(ip: string): boolean {
  const family = isIP(ip);
  try {
    if (family === 4) return ranges.check(ip, 'ipv4');
    if (family === 6) return ranges.check(ip, 'ipv6');
  } catch {
    // An address BlockList can't read (a zone id, say) isn't Cloudflare's.
  }
  return false;
}

/** DNS gave addresses, and every one is Cloudflare's. */
export const allCloudflare = (addresses: string[]) =>
  addresses.length > 0 && addresses.every(isCloudflareAddress);
