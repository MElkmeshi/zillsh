// The fakeapis service (T-103, T-109), development only: fake cloud provider APIs,
// so the tests never need a real account. Never in production.
//
// Each provider answers the calls Zillsh makes, in its own shape, under its own
// prefix, and only for its dev token (compose.dev.yml passes them in):
//
//   /cloudflare/client/v4  ZILL_CLOUDFLARE_API_URL    M21 (T-103): fixed answers, below
//   /hetzner/v1            ZILL_HETZNER_API_URL       M23 (T-109): hetzner.mjs
//   /digitalocean/v2       ZILL_DIGITALOCEAN_API_URL  M23 (T-109): digitalocean.mjs
//
// Hetzner and DigitalOcean create machines, and there is one: the cloudserver
// service. So one machine exists at a time, on either provider. Everything is held
// in memory: a restart forgets it all, and cloudserver, which asks
// /cloudserver/user-data every second (infra/docker/cloudserver/), empties itself.
//
// Node's own http server, with no packages: nginx, T-103's choice, holds no state.

import dns from 'node:dns/promises';
import http from 'node:http';
import os from 'node:os';
import { digitalocean } from './digitalocean.mjs';
import { hetzner } from './hetzner.mjs';

function env(name) {
  const value = process.env[name];
  if (!value) {
    console.error(`fakeapis: ${name} is not set; compose.dev.yml sets it`);
    process.exit(1);
  }
  return value;
}

// --- Cloudflare (T-103): the same answers, byte for byte, as its nginx had ---

const cloudflareToken = env('ZILL_DEV_CLOUDFLARE_TOKEN');
const cloudflareZone = env('ZILL_DEV_CLOUDFLARE_ZONE');

// Any refused call: a missing header, another scheme or another token. The check
// is exact and case-sensitive.
const cloudflareRefused =
  '{"success":false,"errors":[{"code":1000,"message":"Invalid API Token"}],"messages":[],"result":null}';

// A query argument as nginx's $arg_<name> reads it: the first `name=` (the name in
// any case), its value raw, not decoded.
function nginxArg(query, name) {
  for (const part of query.split('&')) {
    if (part.length > name.length && part[name.length] === '=' && part.slice(0, name.length).toLowerCase() === name) {
      return part.slice(name.length + 1);
    }
  }
  return '';
}

// Cloudflare's paging: page 1 and 20 a page unless asked. A value that isn't a
// positive whole number of at most six digits counts as the default.
const pagingValue = (value, fallback) => (/^[1-9][0-9]{0,5}$/.test(value) ? value : fallback);

function cloudflare(path, query, authorization) {
  if (path !== '/user/tokens/verify' && path !== '/zones') return null;
  if (authorization !== `Bearer ${cloudflareToken}`) return [401, cloudflareRefused];
  if (path === '/user/tokens/verify') {
    return [
      200,
      '{"success":true,"errors":[],"messages":[{"code":10000,"message":"This API Token is valid and active","type":null}],"result":{"id":"00000000000000000000000000000cf0","status":"active"}}',
    ];
  }
  // The one zone, ZILL_DEV_CLOUDFLARE_ZONE. It fits on page 1 at any page size, so
  // later pages are empty.
  const page = pagingValue(nginxArg(query, 'page'), '1');
  const perPage = pagingValue(nginxArg(query, 'per_page'), '20');
  const zones =
    page === '1'
      ? `[{"id":"00000000000000000000000000000cf1","name":${JSON.stringify(cloudflareZone)},"status":"active","paused":false,"type":"full"}]`
      : '[]';
  const count = page === '1' ? 1 : 0;
  return [
    200,
    `{"success":true,"errors":[],"messages":[],"result":${zones},"result_info":{"page":${page},"per_page":${perPage},"count":${count},"total_count":1,"total_pages":1}}`,
  ];
}

// --- The one machine: the cloudserver service ---

// How long a created machine is `initializing` (Hetzner) or `new` (DigitalOcean)
// before it runs. Its user data is served only from then on, as cloud-init runs
// once the machine boots, so SSH answers a second or two after it runs.
const BOOT_MS = 5000;

const cloud = {
  // The machine that holds cloudserver: { label, userData, created }.
  holder: null,

  booted(machine) {
    return Date.now() - machine.created >= BOOT_MS;
  },

  // cloudserver's IPv4 address, the machine's public one; null when it isn't running.
  async address() {
    try {
      return (await dns.lookup('cloudserver', { family: 4 })).address;
    } catch {
      return null;
    }
  },

  // The netmask and gateway of the network fakeapis shares with that address.
  network(ip) {
    const number = (text) => text.split('.').reduce((n, octet) => ((n << 8) | Number(octet)) >>> 0, 0);
    const text = (n) => [24, 16, 8, 0].map((shift) => (n >>> shift) & 255).join('.');
    for (const entry of Object.values(os.networkInterfaces()).flat()) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      const net = (address) => (number(address) & number(entry.netmask)) >>> 0;
      if (net(entry.address) === net(ip)) return { netmask: entry.netmask, gateway: text(net(ip) + 1) };
    }
    return { netmask: '255.255.255.0', gateway: ip.replace(/\.\d+$/, '.1') };
  },

  // A new machine on cloudserver, named for the log, such as "Hetzner server 60000001".
  take(label, userData) {
    this.holder = { label, userData, created: Date.now() };
    console.log(`fakeapis: ${label} created on cloudserver`);
    return this.holder;
  },

  free(machine) {
    if (this.holder !== machine) return;
    this.holder = null;
    console.log(`fakeapis: ${machine.label} deleted; cloudserver empties itself`);
  },

  // Why a second machine is refused, for the provider's own refusal.
  heldBy() {
    return `the fake has one machine, cloudserver, and ${this.holder.label} holds it`;
  },
};

const providers = {
  '/hetzner/v1': hetzner({ token: env('ZILL_DEV_HETZNER_TOKEN'), cloud }),
  '/digitalocean/v2': digitalocean({ token: env('ZILL_DEV_DIGITALOCEAN_TOKEN'), cloud }),
};

// --- The server ---

const MAX_BODY = 1024 * 1024;

function send(res, status, type, body) {
  if (type) res.setHeader('Content-Type', type);
  res.writeHead(status);
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function handle(req, res) {
  const mark = req.url.indexOf('?');
  const path = mark < 0 ? req.url : req.url.slice(0, mark);
  const query = mark < 0 ? '' : req.url.slice(mark + 1);

  if (path === '/fakeapis-ok') return send(res, 200, 'text/plain', 'ok\n');

  // The stand-in for cloud-init on cloudserver asks this every second: the running
  // machine's user data, or 404 when none runs. Like a cloud's metadata service,
  // which only the machine itself reaches; here, anything on the dev network.
  if (path === '/cloudserver/user-data') {
    const machine = cloud.holder;
    if (!machine || !cloud.booted(machine)) return send(res, 404, 'text/plain', 'no machine runs on cloudserver\n');
    return send(res, 200, 'text/plain; charset=utf-8', machine.userData);
  }

  if (path.startsWith('/cloudflare/client/v4/')) {
    const answer = cloudflare(path.slice('/cloudflare/client/v4'.length), query, req.headers.authorization);
    if (answer) return send(res, answer[0], 'application/json', answer[1]);
  }

  for (const [prefix, provider] of Object.entries(providers)) {
    if (path !== prefix && !path.startsWith(`${prefix}/`)) continue;
    const body = await readBody(req);
    if (body === null) return send(res, 413, 'text/plain', 'request body too large\n');
    const [status, value] = await provider({
      method: req.method,
      path: path.slice(prefix.length),
      params: new URLSearchParams(query),
      authorization: req.headers.authorization,
      body,
      base: `http://${req.headers.host ?? 'fakeapis'}${prefix}`,
    });
    if (value === undefined) return send(res, status);
    return send(res, status, 'application/json', JSON.stringify(value));
  }

  send(res, 404, 'text/plain', 'not found\n');
}

http
  .createServer((req, res) => {
    // One line a request, without its query, headers or body: no token or user data.
    res.on('finish', () => {
      if (!req.url.startsWith('/cloudserver/') && req.url !== '/fakeapis-ok') {
        console.log(`${req.method} ${req.url.split('?')[0]} ${res.statusCode}`);
      }
    });
    handle(req, res).catch((error) => {
      console.error('fakeapis:', error);
      if (!res.headersSent) send(res, 500, 'text/plain', 'fakeapis failed; see its log\n');
    });
  })
  .listen(80, () => console.log('fakeapis: listening on port 80'));
