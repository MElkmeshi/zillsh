// The fake DigitalOcean API (T-109), development only, under /digitalocean/v2:
// ZILL_DIGITALOCEAN_API_URL in compose.dev.yml. The calls Zillsh makes (T-110), in
// the shape of DigitalOcean's API v2 reference
// (https://docs.digitalocean.com/reference/api/digitalocean/), for the dev token
// ZILL_DEV_DIGITALOCEAN_TOKEN only:
//
//   GET /account, GET /regions, GET /sizes, POST /droplets, GET /droplets/{id},
//   DELETE /droplets/{id}, POST /firewalls, DELETE /firewalls/{id}
//
// A created Droplet is cloudserver: `new` for a few seconds, then `active`, when
// its networks list cloudserver's address as the public IPv4. The catalog resembles
// DigitalOcean's, with more sizes than one page holds; its prices are plausible,
// not today's.

import { randomUUID } from 'node:crypto';
import { iso, parseObject, positive, route } from './util.mjs';

const FEATURES = ['backups', 'ipv6', 'metadata', 'install_agent', 'storage', 'image_transfer'];

// In DigitalOcean's order. Those marked false are listed but closed to new Droplets.
const regions = [
  ['nyc1', 'New York 1'], ['sfo1', 'San Francisco 1', false], ['nyc2', 'New York 2', false],
  ['ams2', 'Amsterdam 2', false], ['sgp1', 'Singapore 1'], ['lon1', 'London 1'], ['nyc3', 'New York 3'],
  ['ams3', 'Amsterdam 3'], ['fra1', 'Frankfurt 1'], ['tor1', 'Toronto 1'], ['sfo2', 'San Francisco 2'],
  ['blr1', 'Bangalore 1'], ['sfo3', 'San Francisco 3'], ['syd1', 'Sydney 1'], ['atl1', 'Atlanta 1'],
].map(([slug, name, available = true], index) => ({
  slug, name, available, vpc: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
}));
const OPEN = regions.filter((r) => r.available).map((r) => r.slug);

const sizes = [
  // slug, memory (MB), vCPUs, disk (GB), transfer (TB), $ a month, description, regions it is not in
  ['s-1vcpu-512mb-10gb', 512, 1, 10, 0.5, 4, 'Basic', ['nyc3', 'lon1', 'tor1', 'sfo2', 'blr1', 'atl1']],
  ['s-1vcpu-1gb', 1024, 1, 25, 1, 6, 'Basic'],
  ['s-1vcpu-1gb-amd', 1024, 1, 25, 1, 7, 'Basic AMD', ['tor1', 'blr1', 'atl1']],
  ['s-1vcpu-1gb-intel', 1024, 1, 25, 1, 7, 'Basic Intel', ['atl1']],
  ['s-1vcpu-2gb', 2048, 1, 50, 2, 12, 'Basic'],
  ['s-1vcpu-2gb-amd', 2048, 1, 50, 2, 14, 'Basic AMD', ['tor1', 'blr1', 'atl1']],
  ['s-1vcpu-2gb-intel', 2048, 1, 50, 2, 14, 'Basic Intel', ['atl1']],
  ['s-2vcpu-2gb', 2048, 2, 60, 3, 18, 'Basic'],
  ['s-2vcpu-2gb-amd', 2048, 2, 60, 3, 21, 'Basic AMD', ['tor1', 'blr1', 'atl1']],
  ['s-2vcpu-2gb-intel', 2048, 2, 60, 3, 21, 'Basic Intel', ['atl1']],
  ['s-2vcpu-4gb', 4096, 2, 80, 4, 24, 'Basic'],
  ['s-2vcpu-4gb-amd', 4096, 2, 80, 4, 28, 'Basic AMD', ['tor1', 'blr1', 'atl1']],
  ['s-2vcpu-4gb-intel', 4096, 2, 80, 4, 28, 'Basic Intel', ['atl1']],
  ['c-2', 4096, 2, 25, 4, 42, 'CPU-Optimized'],
  ['c2-2vcpu-4gb', 4096, 2, 50, 4, 47, 'CPU-Optimized 2x SSD', ['atl1']],
  ['s-4vcpu-8gb', 8192, 4, 160, 5, 48, 'Basic'],
  ['s-4vcpu-8gb-amd', 8192, 4, 160, 5, 56, 'Basic AMD', ['tor1', 'blr1', 'atl1']],
  ['s-4vcpu-8gb-intel', 8192, 4, 160, 5, 56, 'Basic Intel', ['atl1']],
  ['g-2vcpu-8gb', 8192, 2, 25, 4, 63, 'General Purpose', ['atl1']],
  ['gd-2vcpu-8gb', 8192, 2, 50, 4, 68, 'General Purpose 2x SSD', ['atl1']],
  ['m-2vcpu-16gb', 16384, 2, 50, 4, 84, 'Memory-Optimized', ['atl1']],
  ['s-8vcpu-16gb', 16384, 8, 320, 6, 96, 'Basic'],
  ['s-8vcpu-16gb-amd', 16384, 8, 320, 6, 112, 'Basic AMD', ['tor1', 'blr1', 'atl1']],
  ['s-8vcpu-16gb-intel', 16384, 8, 320, 6, 112, 'Basic Intel', ['atl1']],
  ['so-2vcpu-16gb', 16384, 2, 300, 4, 131, 'Storage-Optimized', ['sgp1', 'blr1', 'syd1', 'atl1']],
].map(([slug, memory, vcpus, disk, transfer, price_monthly, description, except = []]) => ({
  slug, memory, vcpus, disk, transfer, price_monthly,
  price_hourly: Math.round((price_monthly / 672) * 100000) / 100000,
  regions: OPEN.filter((r) => !except.includes(r)),
  available: true,
  description,
  disk_info: [{ type: 'local', size: { amount: disk, unit: 'gib' } }],
}));

const regionView = (r) => ({
  name: r.name,
  slug: r.slug,
  features: FEATURES,
  available: r.available,
  sizes: sizes.filter((s) => s.regions.includes(r.slug)).map((s) => s.slug),
});

// Ubuntu 24.04, the release Zillsh creates, and two others.
const images = [
  [164185220, '24.04 (LTS) x64', 'Ubuntu', 'ubuntu-24-04-x64', '2024-09-23T16:17:46Z', 7, 2.38, 'Ubuntu 24.04 (LTS) x64'],
  [129211873, '22.04 (LTS) x64', 'Ubuntu', 'ubuntu-22-04-x64', '2023-04-25T19:14:37Z', 7, 2.27, 'Ubuntu 22.04 (LTS) x64'],
  [161395009, '12 x64', 'Debian', 'debian-12-x64', '2024-07-29T15:41:03Z', 7, 1.29, 'Debian 12 x64'],
].map(([id, name, distribution, slug, created_at, min_disk_size, size_gigabytes, description]) => ({
  id, name, distribution, slug, public: true, regions: OPEN, created_at, type: 'base',
  min_disk_size, size_gigabytes, description, tags: [], status: 'available', error_message: '',
}));

// The fake's account. Its Droplet limit is 1: there is one cloudserver.
const account = {
  droplet_limit: 1,
  floating_ip_limit: 3,
  email: 'dev@zill.test',
  name: 'Zillsh development',
  uuid: 'f1a7e00000000000000000000000000000000001',
  email_verified: true,
  status: 'active',
  status_message: '',
  team: { uuid: 'f1a7e00000000000000000000000000000000002', name: 'Zillsh development' },
};

const error = (status, id, message) => [status, { id, message }];
const unprocessable = (message) => error(422, 'unprocessable_entity', message);
const notFound = () => error(404, 'not_found', 'The resource you requested could not be found.');
const badBody = () => error(400, 'bad_request', 'error parsing request body');

// DigitalOcean's paging: page 1 and 20 a page, at most 200. The links name only
// the pages that exist; a list on one page has none.
function list(params, base, path, key, items) {
  const perPage = Math.min(positive(params.get('per_page')) ?? 20, 200);
  const page = positive(params.get('page')) ?? 1;
  const last = Math.max(1, Math.ceil(items.length / perPage));
  const link = (n) => `${base}${path}?page=${n}&per_page=${perPage}`;
  const pages = {};
  if (page > 1) Object.assign(pages, { first: link(1), prev: link(Math.min(page - 1, last)) });
  if (page < last) Object.assign(pages, { next: link(page + 1), last: link(last) });
  return [200, {
    [key]: items.slice((page - 1) * perPage, page * perPage),
    links: Object.keys(pages).length > 0 ? { pages } : {},
    meta: { total: items.length },
  }];
}

// What is wrong with a firewall rule, or null. `places` is sources or destinations.
function ruleProblem(rule, places) {
  if (!rule || typeof rule !== 'object') return 'each rule must be an object';
  if (!['tcp', 'udp', 'icmp'].includes(rule.protocol)) return 'protocol must be tcp, udp or icmp';
  if (rule.protocol !== 'icmp' && !/^(\d{1,5}(-\d{1,5})?|all)$/.test(rule.ports ?? '')) {
    return 'ports is required for tcp and udp: 22, 8000-9000, 0 or all';
  }
  const where = rule[places];
  if (!where || typeof where !== 'object' || Object.keys(where).length === 0) return `${places} is required`;
  return null;
}

export function digitalocean({ token, cloud }) {
  const droplets = new Map();
  const firewalls = new Map();
  const ids = { droplet: 500000000, action: 2500000000 };

  const dropletView = (d) => {
    const active = cloud.booted(d.machine);
    return {
      id: d.id,
      name: d.name,
      memory: d.size.memory,
      vcpus: d.size.vcpus,
      disk: d.size.disk,
      disk_info: d.size.disk_info,
      locked: false,
      status: active ? 'active' : 'new',
      kernel: null,
      created_at: iso(d.machine.created),
      features: ['droplet_agent', 'private_networking'],
      backup_ids: [],
      next_backup_window: null,
      snapshot_ids: [],
      image: d.image,
      volume_ids: [],
      size: d.size,
      size_slug: d.size.slug,
      // Addresses come once the Droplet is active: its VPC's, then cloudserver's.
      networks: active
        ? {
            v4: [
              { ip_address: '10.110.0.2', netmask: '255.255.240.0', gateway: '10.110.0.1', type: 'private' },
              { ip_address: d.ip, ...cloud.network(d.ip), type: 'public' },
            ],
            v6: [], // cloudserver has no IPv6
          }
        : { v4: [], v6: [] },
      region: regionView(d.region),
      tags: d.tags,
      vpc_uuid: d.region.vpc,
    };
  };

  async function createDroplet(input, base) {
    if (!input) return badBody();
    if (input.names !== undefined) return unprocessable('The fake creates one Droplet a call: send name, not names.');
    const { name, region, size, image, user_data = '', ssh_keys = [], tags = [] } = input;
    if (typeof name !== 'string' || name === '') return unprocessable('Name is required.');
    if (!/^[a-zA-Z0-9.-]{1,255}$/.test(name)) {
      return unprocessable('Only valid hostname characters are allowed. (a-z, A-Z, 0-9, . and -)');
    }
    const chosenSize = sizes.find((s) => s.slug === size);
    if (!chosenSize) return unprocessable('You specified an invalid size for Droplet creation.');
    const chosenImage = images.find((i) => i.slug === image || (image !== '' && String(i.id) === String(image)));
    if (!chosenImage) return unprocessable('You specified an invalid image for Droplet creation.');
    // A region's slug, or a prefix such as nyc for any of its datacenters, or none.
    const open = regions.filter((r) => r.available);
    const place = region === undefined
      ? open.find((r) => chosenSize.regions.includes(r.slug))
      : open.find((r) => r.slug === region)
        ?? (/^[a-z]+$/.test(region) ? open.find((r) => r.slug.startsWith(region) && chosenSize.regions.includes(r.slug)) : undefined);
    if (!place) return unprocessable('You specified an invalid region for Droplet creation.');
    if (!chosenSize.regions.includes(place.slug)) return unprocessable('Size is not available in this region.');
    if (typeof user_data !== 'string') return unprocessable('user_data must be a string.');
    if (Buffer.byteLength(user_data) > 64 * 1024) return unprocessable('user_data must not exceed 64 KiB.');
    if (!Array.isArray(ssh_keys) || ssh_keys.length > 0) {
      return unprocessable('You specified invalid SSH key ids for Droplet creation: the fake keeps no SSH keys.');
    }
    if (cloud.holder) return unprocessable(`creating this/these droplet(s) will exceed your droplet limit: ${cloud.heldBy()}`);
    const ip = await cloud.address();
    if (!ip) {
      return error(503, 'service_unavailable', 'cloudserver is not running: docker compose -f compose.dev.yml up -d --wait cloudserver');
    }

    const id = ++ids.droplet;
    const droplet = {
      id, name, size: chosenSize, image: chosenImage, region: place, ip,
      tags: Array.isArray(tags) ? tags : [],
      machine: cloud.take(`DigitalOcean droplet ${id}`, user_data),
    };
    droplets.set(id, droplet);
    const action = ++ids.action;
    return [202, {
      droplet: dropletView(droplet),
      links: { actions: [{ id: action, rel: 'create', href: `${base}/actions/${action}` }] },
    }];
  }

  function createFirewall(input) {
    if (!input) return badBody();
    const { name, inbound_rules = [], outbound_rules = [], droplet_ids = [], tags = [] } = input;
    if (typeof name !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,254}$/.test(name)) {
      return unprocessable('name must begin with an alphanumeric character, followed by alphanumeric characters, periods (.) or dashes (-).');
    }
    for (const [rules, places] of [[inbound_rules, 'sources'], [outbound_rules, 'destinations']]) {
      if (!Array.isArray(rules)) return unprocessable(`${places === 'sources' ? 'inbound' : 'outbound'}_rules must be a list.`);
      for (const rule of rules) {
        const problem = ruleProblem(rule, places);
        if (problem) return unprocessable(problem);
      }
    }
    if (!Array.isArray(droplet_ids)) return unprocessable('droplet_ids must be a list.');
    const missing = droplet_ids.find((id) => !droplets.has(id));
    if (missing !== undefined) return unprocessable(`Droplet ${missing} was not found.`);

    const firewall = {
      id: randomUUID(),
      name,
      status: 'waiting',
      inbound_rules,
      outbound_rules,
      created_at: iso(Date.now()),
      droplet_ids: [...droplet_ids],
      tags: Array.isArray(tags) ? tags : [],
      pending_changes: droplet_ids.map((id) => ({ droplet_id: id, removing: false, status: 'waiting' })),
    };
    firewalls.set(firewall.id, firewall);
    return [202, { firewall }];
  }

  return async ({ method, path, params, authorization, body, base }) => {
    if (authorization !== `Bearer ${token}`) return error(401, 'unauthorized', 'Unable to authenticate you.');
    const [where, id] = route(method, path, ['droplets', 'firewalls']);
    const droplet = id === null ? undefined : droplets.get(Number(id));
    const firewall = id === null ? undefined : firewalls.get(id);

    switch (where) {
      case 'GET /account':
        return [200, { account }];
      case 'GET /regions':
        return list(params, base, '/regions', 'regions', regions.map(regionView));
      case 'GET /sizes':
        return list(params, base, '/sizes', 'sizes', sizes);
      case 'POST /droplets':
        return createDroplet(parseObject(body), base);
      case 'GET /droplets/{id}':
        return droplet ? [200, { droplet: dropletView(droplet) }] : notFound();
      case 'DELETE /droplets/{id}':
        if (!droplet) return notFound();
        // Gone at once, and out of every firewall.
        droplets.delete(droplet.id);
        for (const f of firewalls.values()) f.droplet_ids = f.droplet_ids.filter((d) => d !== droplet.id);
        cloud.free(droplet.machine);
        return [204];
      case 'POST /firewalls':
        return createFirewall(parseObject(body));
      case 'DELETE /firewalls/{id}':
        if (!firewall) return notFound();
        firewalls.delete(firewall.id);
        return [204];
    }
    const known = ['/account', '/regions', '/sizes', '/droplets', '/droplets/{id}', '/firewalls', '/firewalls/{id}'];
    if (known.includes(where.slice(where.indexOf(' ') + 1))) return error(405, 'method_not_allowed', `${method} is not allowed here.`);
    return notFound();
  };
}
