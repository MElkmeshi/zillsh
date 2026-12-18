// The fake Hetzner Cloud API (T-109), development only, under /hetzner/v1:
// ZILL_HETZNER_API_URL in compose.dev.yml. The calls Zillsh makes (T-110), in the
// shape of Hetzner's reference (https://docs.hetzner.cloud/reference/cloud), for the
// dev token ZILL_DEV_HETZNER_TOKEN only:
//
//   GET /locations, GET /server_types, GET /images (filters: type, status, name,
//   architecture), POST /servers, GET /servers/{id}, DELETE /servers/{id},
//   POST /firewalls, DELETE /firewalls/{id}
//
// A created server is cloudserver: `initializing` for a few seconds, then `running`,
// with cloudserver's address as its public IPv4. The catalog resembles Hetzner's;
// its prices are plausible, not today's.

import { randomBytes } from 'node:crypto';
import { iso, parseObject, positive, route } from './util.mjs';

const EU = ['fsn1', 'nbg1', 'hel1'];
const ALL = [...EU, 'ash', 'hil', 'sin'];

const locations = [
  [1, 'fsn1', 'Falkenstein DC Park 1', 'DE', 'Falkenstein', 50.47612, 12.370071, 'eu-central'],
  [2, 'nbg1', 'Nuremberg DC Park 1', 'DE', 'Nuremberg', 49.452102, 11.076665, 'eu-central'],
  [3, 'hel1', 'Helsinki DC Park 1', 'FI', 'Helsinki', 60.169855, 24.938379, 'eu-central'],
  [4, 'ash', 'Ashburn, VA', 'US', 'Ashburn, VA', 39.045821, -77.487073, 'us-east'],
  [5, 'hil', 'Hillsboro, OR', 'US', 'Hillsboro, OR', 45.54222, -122.951924, 'us-west'],
  [6, 'sin', 'Singapore', 'SG', 'Singapore', 1.283333, 103.833333, 'ap-southeast'],
].map(([id, name, description, country, city, latitude, longitude, network_zone]) => ({
  id, name, description, country, city, latitude, longitude, network_zone,
}));

// Per location: the price against the EU's, and the traffic included, in bytes.
const TIB = 1024 ** 4;
const regional = {
  fsn1: [1, 20 * TIB], nbg1: [1, 20 * TIB], hel1: [1, 20 * TIB],
  ash: [1.2, 1 * TIB], hil: [1.2, 1 * TIB], sin: [1.4, 0.5 * TIB],
};

// Where a type is sold, and where it is, for now, sold out.
const serverTypes = [
  // id, name, cores, memory (GB), disk (GB), cpu_type, architecture, € a month net in the EU, locations, sold out in
  [114, 'cx23', 2, 4, 40, 'shared', 'x86', 3.49, EU],
  [115, 'cx33', 4, 8, 80, 'shared', 'x86', 5.49, EU],
  [116, 'cx43', 8, 16, 160, 'shared', 'x86', 9.49, EU],
  [117, 'cpx12', 1, 2, 40, 'shared', 'x86', 5.99, ALL],
  [118, 'cpx22', 2, 4, 80, 'shared', 'x86', 7.99, ALL],
  [119, 'cpx32', 4, 8, 160, 'shared', 'x86', 13.99, ALL],
  [45, 'cax11', 2, 4, 40, 'shared', 'arm', 3.79, EU],
  [93, 'cax21', 4, 8, 80, 'shared', 'arm', 6.49, EU, ['hel1']],
  [96, 'ccx13', 2, 8, 80, 'dedicated', 'x86', 12.49, ALL],
].map(([id, name, cores, memory, disk, cpu_type, architecture, monthly, sold, soldOut = []]) => ({
  id, name, cores, memory, disk, cpu_type, architecture, monthly, sold, soldOut,
}));

// Ubuntu 24.04, the release Zillsh creates, and two others, each for x86 and arm.
const images = [
  [161547269, 'ubuntu-24.04', 'Ubuntu 24.04', 'ubuntu', '24.04', 'x86', '2024-04-25T14:37:21Z'],
  [161547270, 'ubuntu-24.04', 'Ubuntu 24.04', 'ubuntu', '24.04', 'arm', '2024-04-25T14:37:55Z'],
  [67794396, 'ubuntu-22.04', 'Ubuntu 22.04', 'ubuntu', '22.04', 'x86', '2022-04-21T13:32:38Z'],
  [103908070, 'ubuntu-22.04', 'Ubuntu 22.04', 'ubuntu', '22.04', 'arm', '2023-01-12T10:48:07Z'],
  [114690387, 'debian-12', 'Debian 12', 'debian', '12', 'x86', '2023-06-13T06:00:02Z'],
  [114690389, 'debian-12', 'Debian 12', 'debian', '12', 'arm', '2023-06-13T06:00:05Z'],
].map(([id, name, description, os_flavor, os_version, architecture, created]) => ({
  id, type: 'system', status: 'available', name, description, image_size: null, disk_size: 5,
  created, created_from: null, bound_to: null, os_flavor, os_version, rapid_deploy: true,
  protection: { delete: false }, deprecation: null, deleted: null, labels: {}, architecture,
}));

// Hetzner's prices are decimal strings: 10 places net, 16 gross (19 % VAT).
const money = (net) => ({
  net: `${net.toFixed(4)}000000`,
  gross: `${(Math.round(net * 1.19 * 10000) / 10000).toFixed(4)}000000000000`,
});

const typeView = (t) => ({
  id: t.id,
  name: t.name,
  description: t.name.toUpperCase(),
  cores: t.cores,
  memory: t.memory,
  disk: t.disk,
  prices: t.sold.map((name) => {
    const [factor, traffic] = regional[name];
    const monthly = Math.round(t.monthly * factor * 100) / 100;
    return {
      location: name,
      price_hourly: money(Math.round((monthly / 672) * 10000) / 10000),
      price_monthly: money(monthly),
      included_traffic: traffic,
      price_per_tb_traffic: money(1),
    };
  }),
  storage_type: 'local',
  cpu_type: t.cpu_type,
  category: t.cpu_type === 'shared' ? 'Shared vCPU' : 'Dedicated vCPU',
  architecture: t.architecture,
  deprecation: null,
  locations: t.sold.map((name) => ({
    id: locations.find((l) => l.name === name).id,
    name,
    deprecation: null,
    recommended: false,
    available: !t.soldOut.includes(name),
  })),
});

const error = (status, code, message, details = {}) => [status, { error: { code, message, details } }];
const invalid = (field, message) =>
  error(422, 'invalid_input', `invalid input in field '${field}': ${message}`, {
    fields: [{ name: field, messages: [message] }],
  });

// Hetzner's paging: page 1 and 25 a page, at most 50. A value it can't use counts
// as the default.
function list(params, key, items) {
  const asked = positive(params.get('per_page'));
  const perPage = asked !== null && asked <= 50 ? asked : 25;
  const page = positive(params.get('page')) ?? 1;
  const last = Math.max(1, Math.ceil(items.length / perPage));
  return [200, {
    [key]: items.slice((page - 1) * perPage, page * perPage),
    meta: {
      pagination: {
        page,
        per_page: perPage,
        previous_page: page > 1 ? page - 1 : null,
        next_page: page < last ? page + 1 : null,
        last_page: last,
        total_entries: items.length,
      },
    },
  }];
}

const byIdOrName = (items, value) => items.find((x) => x.name === value || (value !== '' && String(x.id) === String(value)));

// An RFC 1123 host name, as Hetzner wants a server's name.
const HOSTNAME = /^(?=.{1,253}$)[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

// What is wrong with a firewall rule, or null.
function ruleProblem(rule) {
  if (!rule || typeof rule !== 'object') return 'must be an object';
  if (!['in', 'out'].includes(rule.direction)) return "direction must be 'in' or 'out'";
  if (!['tcp', 'udp', 'icmp', 'esp', 'gre'].includes(rule.protocol)) return 'protocol must be tcp, udp, icmp, esp or gre';
  const ported = ['tcp', 'udp'].includes(rule.protocol);
  if (ported && !/^(\d{1,5}(-\d{1,5})?|any)$/.test(rule.port ?? '')) return 'port is required for tcp and udp: 22, 1024-5000 or any';
  if (!ported && rule.port != null) return 'port is only for tcp and udp';
  const ips = rule.direction === 'in' ? 'source_ips' : 'destination_ips';
  if (!Array.isArray(rule[ips]) || rule[ips].length === 0) return `${ips} is required`;
  return null;
}

export function hetzner({ token, cloud }) {
  const servers = new Map();
  const firewalls = new Map();
  const ids = { server: 60000000, firewall: 2000000, ip: 80000000, action: 500000000 };

  const action = (command, resources, done) => {
    const now = iso(Date.now());
    return {
      id: ++ids.action, command, status: done ? 'success' : 'running', progress: done ? 100 : 0,
      started: now, finished: done ? now : null, resources, error: null,
    };
  };

  const serverView = (s) => {
    const running = cloud.booted(s.machine);
    return {
      id: s.id,
      name: s.name,
      status: running ? 'running' : 'initializing',
      created: iso(s.machine.created),
      public_net: {
        ipv4: { id: s.ipId, ip: s.ip, blocked: false, dns_ptr: `static.${s.ip.split('.').reverse().join('.')}.clients.your-server.de` },
        ipv6: null, // cloudserver has no IPv6
        floating_ips: [],
        firewalls: [...s.firewalls].map((id) => ({ id, status: running ? 'applied' : 'pending' })),
      },
      private_net: [],
      server_type: typeView(s.type),
      location: s.location,
      image: s.image,
      iso: null,
      rescue_enabled: false,
      locked: false,
      backup_window: null,
      outgoing_traffic: 0,
      ingoing_traffic: 0,
      included_traffic: regional[s.location.name][1],
      protection: { delete: false, rebuild: false },
      labels: s.labels,
      volumes: [],
      load_balancers: [],
      primary_disk_size: s.type.disk,
      placement_group: null,
    };
  };

  const firewallView = (f) => ({
    id: f.id,
    name: f.name,
    labels: f.labels,
    created: iso(f.created),
    rules: f.rules,
    applied_to: [...servers.values()]
      .filter((s) => s.firewalls.has(f.id))
      .map((s) => ({ type: 'server', server: { id: s.id } })),
  });

  async function createServer(input) {
    if (!input) return error(400, 'json_error', 'invalid JSON in the request body');
    const { name, server_type, image, location, user_data = '', firewalls: chosen = [], ssh_keys = [], labels = {} } = input;
    if (typeof name !== 'string' || name === '') return invalid('name', 'is required');
    if (!HOSTNAME.test(name)) return invalid('name', 'must be a valid hostname (RFC 1123)');
    if ([...servers.values()].some((s) => s.name === name)) {
      return error(409, 'uniqueness_error', 'server name is already used', { fields: [{ name: 'name' }] });
    }
    const type = byIdOrName(serverTypes, server_type);
    if (!type) return invalid('server_type', `server type ${server_type} not found`);
    const place = location === undefined
      ? locations.find((l) => type.sold.includes(l.name) && !type.soldOut.includes(l.name))
      : byIdOrName(locations, location);
    if (!place) return invalid('location', `location ${location} not found`);
    if (!type.sold.includes(place.name)) {
      return invalid('server_type', `server type ${type.name} is not supported in location ${place.name}`);
    }
    if (type.soldOut.includes(place.name)) {
      return error(412, 'resource_unavailable', `server type ${type.name} is unavailable in location ${place.name}`);
    }
    // An image's name means the one for the type's architecture.
    const picked = images.find((i) => (i.name === image || String(i.id) === String(image)) && i.architecture === type.architecture);
    if (!picked) return invalid('image', `image ${image} not found for architecture ${type.architecture}`);
    if (typeof user_data !== 'string') return invalid('user_data', 'must be a string');
    if (Buffer.byteLength(user_data) > 32 * 1024) return invalid('user_data', 'is too long: at most 32 KiB');
    if (!Array.isArray(ssh_keys)) return invalid('ssh_keys', 'must be a list');
    if (ssh_keys.length > 0) {
      return error(404, 'not_found', `SSH key '${ssh_keys[0]}' not found: the fake keeps no SSH keys`);
    }
    if (!Array.isArray(chosen) || chosen.some((f) => !f || typeof f !== 'object')) {
      return invalid('firewalls', 'must be a list of {"firewall": id}');
    }
    const missing = chosen.find((f) => !firewalls.has(f.firewall));
    if (missing) return error(404, 'not_found', `firewall with ID '${missing.firewall}' not found`);
    if (cloud.holder) {
      return error(403, 'resource_limit_exceeded', `server limit exceeded: ${cloud.heldBy()}`, {
        limits: [{ name: 'server_limit' }],
      });
    }
    const ip = await cloud.address();
    if (!ip) {
      return error(503, 'unavailable', 'cloudserver is not running: docker compose -f compose.dev.yml up -d --wait cloudserver');
    }

    const id = ++ids.server;
    const server = {
      id, name, type, location: place, image: picked, ip, ipId: ++ids.ip,
      firewalls: new Set(chosen.map((f) => f.firewall)),
      labels: labels && typeof labels === 'object' ? labels : {},
      machine: cloud.take(`Hetzner server ${id}`, user_data),
    };
    servers.set(id, server);
    const resources = [{ id, type: 'server' }];
    return [201, {
      server: serverView(server),
      action: action('create_server', resources, false),
      next_actions: [action('start_server', resources, false)],
      // Hetzner sets a root password when no SSH key is given, and answers it once.
      root_password: randomBytes(15).toString('base64url'),
    }];
  }

  function createFirewall(input) {
    if (!input) return error(400, 'json_error', 'invalid JSON in the request body');
    const { name, labels = {}, rules = [], apply_to = [] } = input;
    if (typeof name !== 'string' || name.trim() === '') return invalid('name', 'is required');
    if ([...firewalls.values()].some((f) => f.name === name)) {
      return error(409, 'uniqueness_error', 'firewall name is already used', { fields: [{ name: 'name' }] });
    }
    if (!Array.isArray(rules)) return invalid('rules', 'must be a list');
    for (const [index, rule] of rules.entries()) {
      const problem = ruleProblem(rule);
      if (problem) return invalid(`rules[${index}]`, problem);
    }
    if (!Array.isArray(apply_to)) return invalid('apply_to', 'must be a list');
    for (const target of apply_to) {
      if (target?.type === 'server') {
        if (!servers.has(target.server?.id)) {
          return error(422, 'firewall_resource_not_found', `server with ID '${target.server?.id}' not found`);
        }
      } else if (target?.type !== 'label_selector') {
        return invalid('apply_to', "type must be 'server' or 'label_selector'");
      }
    }

    const firewall = {
      id: ++ids.firewall,
      name,
      labels: labels && typeof labels === 'object' ? labels : {},
      created: Date.now(),
      rules: rules.map((r) => ({
        description: r.description ?? null,
        direction: r.direction,
        source_ips: r.direction === 'in' ? r.source_ips : [],
        destination_ips: r.direction === 'out' ? r.destination_ips : [],
        protocol: r.protocol,
        port: r.port ?? null,
      })),
    };
    firewalls.set(firewall.id, firewall);
    const targets = apply_to.filter((t) => t.type === 'server').map((t) => servers.get(t.server.id));
    for (const server of targets) server.firewalls.add(firewall.id);
    const actions = [action('set_firewall_rules', [{ id: firewall.id, type: 'firewall' }], true)];
    if (targets.length > 0) {
      actions.push(action('apply_firewall', [...targets.map((s) => ({ id: s.id, type: 'server' })), { id: firewall.id, type: 'firewall' }], true));
    }
    return [201, { firewall: firewallView(firewall), actions }];
  }

  return async ({ method, path, params, authorization, body }) => {
    if (authorization !== `Bearer ${token}`) return error(401, 'unauthorized', 'unable to authenticate');
    const [where, id] = route(method, path, ['servers', 'firewalls']);
    const server = id === null ? undefined : servers.get(Number(id));
    const firewall = id === null ? undefined : firewalls.get(Number(id));
    const name = params.get('name');
    const named = (items) => (name === null ? items : items.filter((x) => x.name === name));

    switch (where) {
      case 'GET /locations':
        return list(params, 'locations', named(locations));
      case 'GET /server_types':
        return list(params, 'server_types', named(serverTypes).map(typeView));
      case 'GET /images': {
        const types = params.getAll('type');
        const statuses = params.getAll('status');
        const architecture = params.get('architecture');
        return list(params, 'images', named(images).filter((i) =>
          (types.length === 0 || types.includes(i.type))
          && (statuses.length === 0 || statuses.includes(i.status))
          && (architecture === null || i.architecture === architecture)));
      }
      case 'POST /servers':
        return createServer(parseObject(body));
      case 'GET /servers/{id}':
        return server ? [200, { server: serverView(server) }] : error(404, 'not_found', `server with ID '${id}' not found`);
      case 'DELETE /servers/{id}':
        if (!server) return error(404, 'not_found', `server with ID '${id}' not found`);
        // Gone at once, as Hetzner says; its firewalls are detached with it.
        servers.delete(server.id);
        cloud.free(server.machine);
        return [200, { action: action('delete_server', [{ id: server.id, type: 'server' }], false) }];
      case 'POST /firewalls':
        return createFirewall(parseObject(body));
      case 'DELETE /firewalls/{id}':
        if (!firewall) return error(404, 'not_found', `firewall with ID '${id}' not found`);
        if ([...servers.values()].some((s) => s.firewalls.has(firewall.id))) {
          return error(422, 'resource_in_use', `firewall with ID '${id}' is still applied to a server`);
        }
        firewalls.delete(firewall.id);
        return [204];
    }
    const known = ['/locations', '/server_types', '/images', '/servers', '/servers/{id}', '/firewalls', '/firewalls/{id}'];
    if (known.includes(where.slice(where.indexOf(' ') + 1))) return error(405, 'method_not_allowed', `${method} is not allowed here`);
    return error(404, 'not_found', `no such call: ${method} ${path}`);
  };
}
