import { fakeFetch, json, noAnswer } from '../../../test/fake-fetch.js';
import { ProviderError } from './cloud-provider.js';
import { Hetzner, HETZNER_RULES } from './hetzner.js';

// Hetzner Cloud's answers, recorded in the shape of its reference
// (https://docs.hetzner.cloud/reference/cloud), as T-109's fake gives them.
const TOKEN = 'a-hetzner-token-that-must-never-show';
const BASE = 'http://hetzner.invalid/v1';

const location = (id: number, name: string, city: string, country: string) => ({
  id,
  name,
  description: `${city} DC Park 1`,
  country,
  city,
  latitude: 50.47612,
  longitude: 12.370071,
  network_zone: 'eu-central',
});
const page = (key: string, items: unknown[], next: number | null = null) =>
  json(200, {
    [key]: items,
    meta: {
      pagination: {
        page: 1,
        per_page: 50,
        previous_page: null,
        next_page: next,
        last_page: next ? next : 1,
        total_entries: items.length,
      },
    },
  });
const money = (net: string) => ({ net, gross: net });
const serverType = (
  name: string,
  memory: number,
  net: string,
  locations: { name: string; available?: boolean }[],
  extra: object = {},
) => ({
  id: 100,
  name,
  description: name.toUpperCase(),
  cores: 2,
  memory,
  disk: 40,
  prices: locations.map((l) => ({
    location: l.name,
    price_hourly: money('0.0100000000'),
    price_monthly: money(net),
    included_traffic: 21990232555520,
    price_per_tb_traffic: money('1.0000000000'),
  })),
  storage_type: 'local',
  cpu_type: 'shared',
  category: 'Shared vCPU',
  architecture: 'x86',
  deprecation: null,
  locations: locations.map((l, i) => ({
    id: i + 1,
    name: l.name,
    deprecation: null,
    recommended: false,
    available: l.available ?? true,
  })),
  ...extra,
});
const server = (status: string) => ({
  server: {
    id: 60000001,
    name: 'web-1',
    status,
    public_net: {
      ipv4: { id: 80000001, ip: '203.0.113.7', blocked: false },
      ipv6: null,
      floating_ips: [],
      firewalls: [{ id: 2000001, status: 'applied' }],
    },
  },
});
const error = (status: number, code: string, message: string) =>
  json(status, { error: { code, message, details: {} } });

async function failure(promise: Promise<unknown>): Promise<string> {
  const error = await promise.then(
    () => {
      throw new Error('expected a failure');
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ProviderError);
  const { message, stack } = error as Error;
  expect(`${message}${stack}`).not.toContain(TOKEN);
  return message;
}

describe("Hetzner's API", () => {
  const hetzner = (...replies: Parameters<typeof fakeFetch>) => {
    const fake = fakeFetch(...replies);
    return {
      sent: fake.sent,
      api: new Hetzner({ baseUrl: BASE, fetch: fake.fetch, retryDelayMs: 0 }),
    };
  };

  it('tests the token with GET /locations, a Bearer header, a timeout and no redirects', async () => {
    const { sent, api } = hetzner(page('locations', []));
    await api.testToken(TOKEN);
    expect(sent).toMatchObject([
      {
        method: 'GET',
        url: `${BASE}/locations?page=1&per_page=50`,
        headers: { Authorization: `Bearer ${TOKEN}` },
        redirect: 'error',
      },
    ]);
    expect(sent[0].signal).toBeInstanceOf(AbortSignal);
  });

  it('names each failure plainly, never with the token', async () => {
    expect(
      await failure(
        hetzner(
          error(401, 'unauthorized', 'unable to authenticate'),
        ).api.testToken(TOKEN),
      ),
    ).toBe('Hetzner refused the token');
    expect(await failure(hetzner(noAnswer).api.testToken(TOKEN))).toBe(
      "Hetzner didn't answer",
    );
    expect(await failure(hetzner(json(503, {})).api.testToken(TOKEN))).toBe(
      'Hetzner answered with HTTP 503',
    );
    expect(
      await failure(
        hetzner(error(429, 'rate_limit_exceeded', 'slow down')).api.testToken(
          TOKEN,
        ),
      ),
    ).toBe('Hetzner is limiting requests: try again in a few minutes');
    expect(
      await failure(hetzner(json(200, { nothing: [] })).api.testToken(TOKEN)),
    ).toBe("Hetzner's answer wasn't understood");
  });

  it('lists the locations, every page, as regions', async () => {
    const { sent, api } = hetzner(
      page('locations', [location(1, 'fsn1', 'Falkenstein', 'DE')], 2),
      page('locations', [location(4, 'ash', 'Ashburn, VA', 'US')]),
    );
    expect(await api.regions(TOKEN)).toEqual([
      { name: 'fsn1', label: 'Falkenstein, DE' },
      { name: 'ash', label: 'Ashburn, VA, US' },
    ]);
    expect(sent.map((s) => s.url)).toEqual([
      `${BASE}/locations?page=1&per_page=50`,
      `${BASE}/locations?page=2&per_page=50`,
    ]);
  });

  it('lists the server types sold in a region with at least 2 GB, cheapest first', async () => {
    const { api } = hetzner(
      page('server_types', [
        serverType('cx23', 4, '3.4900000000', [{ name: 'fsn1' }]),
        serverType('cpx12', 2, '5.9900000000', [{ name: 'fsn1' }]),
        serverType('cx11', 1, '2.0000000000', [{ name: 'fsn1' }]),
        serverType('cax21', 8, '6.4900000000', [
          { name: 'fsn1', available: false },
        ]),
        serverType('ccx13', 8, '12.4900000000', [{ name: 'ash' }]),
        serverType('cx22', 4, '3.0000000000', [{ name: 'fsn1' }], {
          deprecation: { announced: '2025-01-01T00:00:00Z' },
        }),
      ]),
    );
    expect(await api.sizes(TOKEN, 'fsn1')).toEqual([
      {
        name: 'cx23',
        cpus: 2,
        memoryMb: 4096,
        diskGb: 40,
        monthlyPrice: 3.49,
        currency: 'EUR',
      },
      {
        name: 'cpx12',
        cpus: 2,
        memoryMb: 2048,
        diskGb: 40,
        monthlyPrice: 5.99,
        currency: 'EUR',
      },
    ]);
  });

  it('creates a firewall that lets in only 22, 80 and 443, and names a taken name', async () => {
    const { sent, api } = hetzner(
      json(201, { firewall: { id: 2000001, name: 'web-1' }, actions: [] }),
      error(409, 'uniqueness_error', 'firewall name is already used'),
    );
    expect(await api.createFirewall(TOKEN, 'web-1', null)).toBe('2000001');
    expect(sent[0]).toMatchObject({
      method: 'POST',
      url: `${BASE}/firewalls`,
      body: { name: 'web-1', rules: HETZNER_RULES },
    });
    expect(HETZNER_RULES.map((r) => [r.direction, r.protocol, r.port])).toEqual(
      [
        ['in', 'tcp', '22'],
        ['in', 'tcp', '80'],
        ['in', 'tcp', '443'],
      ],
    );
    expect(sent[0].body).not.toHaveProperty('apply_to');
    expect(await failure(api.createFirewall(TOKEN, 'web-1', null))).toBe(
      'Hetzner already has a firewall named web-1',
    );
  });

  it('creates a server from Ubuntu 24.04 by name, behind the firewall, and keeps only its id', async () => {
    const { sent, api } = hetzner(
      json(201, {
        ...server('initializing'),
        action: { id: 1, command: 'create_server' },
        next_actions: [],
        root_password: 'a-root-password-never-kept',
      }),
    );
    const id = await api.createMachine(TOKEN, {
      name: 'web-1',
      region: 'fsn1',
      size: 'cpx22',
      userData: '#cloud-config\n',
      firewallId: '2000001',
    });
    expect(id).toBe('60000001');
    expect(sent[0]).toMatchObject({
      method: 'POST',
      url: `${BASE}/servers`,
      body: {
        name: 'web-1',
        server_type: 'cpx22',
        location: 'fsn1',
        image: 'ubuntu-24.04',
        user_data: '#cloud-config\n',
        start_after_create: true,
        firewalls: [{ firewall: 2000001 }],
      },
    });
    expect(sent[0].body).not.toHaveProperty('ssh_keys');
  });

  it("names the server's refusals, the provider's words included, without the token", async () => {
    const create = (reply: ReturnType<typeof json>) =>
      failure(
        hetzner(reply).api.createMachine(TOKEN, {
          name: 'web-1',
          region: 'hel1',
          size: 'cax21',
          userData: '#cloud-config\n',
          firewallId: null,
        }),
      );
    expect(
      await create(
        error(409, 'uniqueness_error', 'server name is already used'),
      ),
    ).toBe('Hetzner already has a server named web-1');
    expect(
      await create(
        error(412, 'resource_unavailable', 'server type cax21 is unavailable'),
      ),
    ).toBe(
      'Hetzner has no cax21 left in hel1 for now: try another size or region',
    );
    expect(
      await create(
        error(403, 'resource_limit_exceeded', 'server limit exceeded'),
      ),
    ).toBe(
      "Hetzner refused the server: the project's limit of servers is reached",
    );
    expect(
      await create(error(403, 'forbidden', 'insufficient permissions')),
    ).toBe(
      "Hetzner refused the server: the token isn't allowed to (is it read-only?)",
    );
    expect(
      await create(
        error(422, 'invalid_input', "invalid input in field 'name'\n: bad"),
      ),
    ).toBe(
      "Hetzner refused the server: invalid input in field 'name' : bad (HTTP 422, invalid_input)",
    );
    // A message that holds the token is left out.
    expect(
      await create(error(422, 'invalid_input', `bad token ${TOKEN}`)),
    ).toBe('Hetzner refused the server (HTTP 422, invalid_input)');
  });

  it("reads the server's state and public IPv4, and null once it is gone", async () => {
    const { sent, api } = hetzner(
      json(200, server('initializing')),
      json(200, server('running')),
      error(404, 'not_found', "server with ID '60000001' not found"),
    );
    expect(await api.machine(TOKEN, '60000001')).toEqual({
      running: false,
      ipv4: '203.0.113.7',
    });
    expect(await api.machine(TOKEN, '60000001')).toEqual({
      running: true,
      ipv4: '203.0.113.7',
    });
    expect(await api.machine(TOKEN, '60000001')).toBeNull();
    expect(sent[0].url).toBe(`${BASE}/servers/60000001`);
  });

  it('deletes the server, then its firewall once detached; gone counts as deleted', async () => {
    const { sent, api } = hetzner(
      json(200, { action: { id: 2, command: 'delete_server' } }),
      error(404, 'not_found', 'not found'),
      error(422, 'resource_in_use', 'firewall is still applied to a server'),
      json(204),
      error(404, 'not_found', 'not found'),
    );
    await api.deleteMachine(TOKEN, '60000001');
    await api.deleteMachine(TOKEN, '60000001');
    await api.deleteFirewall(TOKEN, '2000001');
    await api.deleteFirewall(TOKEN, '2000001');
    expect(sent.map((s) => `${s.method} ${s.url}`)).toEqual([
      `DELETE ${BASE}/servers/60000001`,
      `DELETE ${BASE}/servers/60000001`,
      `DELETE ${BASE}/firewalls/2000001`,
      `DELETE ${BASE}/firewalls/2000001`,
      `DELETE ${BASE}/firewalls/2000001`,
    ]);
    expect(
      await failure(
        hetzner(
          error(403, 'forbidden', 'insufficient permissions'),
        ).api.deleteMachine(TOKEN, '60000001'),
      ),
    ).toBe(
      "Hetzner refused to delete the server 60000001: the token isn't allowed to (is it read-only?)",
    );
  });
});
