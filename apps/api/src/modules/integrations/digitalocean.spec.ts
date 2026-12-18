import { fakeFetch, json, noAnswer } from '../../../test/fake-fetch.js';
import { ProviderError } from './cloud-provider.js';
import {
  DigitalOcean,
  DIGITALOCEAN_INBOUND,
  DIGITALOCEAN_OUTBOUND,
} from './digitalocean.js';

// DigitalOcean's answers, recorded in the shape of its API v2 reference
// (https://docs.digitalocean.com/reference/api/digitalocean/), as T-109's fake
// gives them.
const TOKEN = 'dop_v1_a-digitalocean-token-that-must-never-show';
const BASE = 'http://digitalocean.invalid/v2';

const error = (status: number, id: string, message: string) =>
  json(status, { id, message });
const list = (key: string, items: unknown[], next?: string) =>
  json(200, {
    [key]: items,
    links: next ? { pages: { next, last: next } } : {},
    meta: { total: items.length },
  });
const size = (
  slug: string,
  memory: number,
  price: number,
  regions: string[],
) => ({
  slug,
  memory,
  vcpus: 2,
  disk: 60,
  transfer: 3,
  price_monthly: price,
  price_hourly: price / 672,
  regions,
  available: true,
  description: 'Basic',
});
const droplet = (status: string, v4: unknown[]) => ({
  droplet: {
    id: 500000001,
    name: 'web-1',
    status,
    networks: { v4, v6: [] },
  },
});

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

describe("DigitalOcean's API", () => {
  const digitalocean = (...replies: Parameters<typeof fakeFetch>) => {
    const fake = fakeFetch(...replies);
    return {
      sent: fake.sent,
      api: new DigitalOcean({ baseUrl: BASE, fetch: fake.fetch }),
    };
  };

  it('tests the token with GET /account, a Bearer header, a timeout and no redirects', async () => {
    const { sent, api } = digitalocean(
      json(200, { account: { droplet_limit: 25, status: 'active' } }),
    );
    await api.testToken(TOKEN);
    expect(sent).toMatchObject([
      {
        method: 'GET',
        url: `${BASE}/account`,
        headers: { Authorization: `Bearer ${TOKEN}` },
        redirect: 'error',
      },
    ]);
    expect(sent[0].signal).toBeInstanceOf(AbortSignal);
    expect(
      await failure(
        digitalocean(
          error(401, 'unauthorized', 'Unable to authenticate you.'),
        ).api.testToken(TOKEN),
      ),
    ).toBe('DigitalOcean refused the token');
    expect(await failure(digitalocean(noAnswer).api.testToken(TOKEN))).toBe(
      "DigitalOcean didn't answer",
    );
  });

  it('lists the open regions', async () => {
    const { sent, api } = digitalocean(
      list('regions', [
        { slug: 'nyc1', name: 'New York 1', available: true },
        { slug: 'sfo1', name: 'San Francisco 1', available: false },
        { slug: 'fra1', name: 'Frankfurt 1', available: true },
      ]),
    );
    expect(await api.regions(TOKEN)).toEqual([
      { name: 'nyc1', label: 'New York 1' },
      { name: 'fra1', label: 'Frankfurt 1' },
    ]);
    expect(sent[0].url).toBe(`${BASE}/regions?page=1&per_page=200`);
  });

  it('lists the sizes of every page sold in a region with at least 2 GB, cheapest first, asking each page by number', async () => {
    const { sent, api } = digitalocean(
      list(
        'sizes',
        [
          size('s-2vcpu-4gb', 4096, 24, ['fra1', 'nyc1']),
          size('s-1vcpu-1gb', 1024, 6, ['fra1']),
        ],
        'https://elsewhere.invalid/v2/sizes?page=2&per_page=200',
      ),
      list('sizes', [
        size('s-1vcpu-2gb', 2048, 12, ['fra1']),
        size('so-2vcpu-16gb', 16384, 131, ['nyc1']),
      ]),
    );
    expect(await api.sizes(TOKEN, 'fra1')).toEqual([
      {
        name: 's-1vcpu-2gb',
        cpus: 2,
        memoryMb: 2048,
        diskGb: 60,
        monthlyPrice: 12,
        currency: 'USD',
      },
      {
        name: 's-2vcpu-4gb',
        cpus: 2,
        memoryMb: 4096,
        diskGb: 60,
        monthlyPrice: 24,
        currency: 'USD',
      },
    ]);
    // links.pages.next is never followed: the token goes to the API alone.
    expect(sent.map((s) => s.url)).toEqual([
      `${BASE}/sizes?page=1&per_page=200`,
      `${BASE}/sizes?page=2&per_page=200`,
    ]);
  });

  it('creates a Droplet from Ubuntu 24.04 with the user data, and keeps its id', async () => {
    const { sent, api } = digitalocean(json(202, droplet('new', [])));
    const id = await api.createMachine(TOKEN, {
      name: 'web-1',
      region: 'fra1',
      size: 's-2vcpu-4gb',
      userData: '#cloud-config\n',
      firewallId: null,
    });
    expect(id).toBe('500000001');
    expect(sent[0]).toMatchObject({
      method: 'POST',
      url: `${BASE}/droplets`,
      body: {
        name: 'web-1',
        region: 'fra1',
        size: 's-2vcpu-4gb',
        image: 'ubuntu-24-04-x64',
        user_data: '#cloud-config\n',
      },
    });
    expect(sent[0].body).not.toHaveProperty('ssh_keys');
    expect(
      await failure(
        digitalocean(
          error(
            422,
            'unprocessable_entity',
            'Size is not available in this region.',
          ),
        ).api.createMachine(TOKEN, {
          name: 'web-1',
          region: 'atl1',
          size: 'so-2vcpu-16gb',
          userData: '#cloud-config\n',
          firewallId: null,
        }),
      ),
    ).toBe(
      'DigitalOcean refused the Droplet: Size is not available in this region. (HTTP 422, unprocessable_entity)',
    );
  });

  it('creates a firewall for the Droplet: in only 22, 80 and 443, out everything', async () => {
    const { sent, api } = digitalocean(
      json(202, {
        firewall: {
          id: 'bb4b2611-3d72-467b-8602-280330ecd65c',
          status: 'waiting',
        },
      }),
    );
    expect(await api.createFirewall(TOKEN, 'web-1', '500000001')).toBe(
      'bb4b2611-3d72-467b-8602-280330ecd65c',
    );
    expect(sent[0]).toMatchObject({
      method: 'POST',
      url: `${BASE}/firewalls`,
      body: {
        name: 'web-1',
        inbound_rules: DIGITALOCEAN_INBOUND,
        outbound_rules: DIGITALOCEAN_OUTBOUND,
        droplet_ids: [500000001],
      },
    });
    expect(DIGITALOCEAN_INBOUND.map((r) => [r.protocol, r.ports])).toEqual([
      ['tcp', '22'],
      ['tcp', '80'],
      ['tcp', '443'],
    ]);
    expect(DIGITALOCEAN_OUTBOUND.map((r) => r.protocol)).toEqual([
      'tcp',
      'udp',
      'icmp',
    ]);
  });

  it("reads the Droplet's state and its public IPv4 by type, and null once it is gone", async () => {
    const { sent, api } = digitalocean(
      json(200, droplet('new', [])),
      json(
        200,
        droplet('active', [
          { ip_address: '10.110.0.2', type: 'private' },
          { ip_address: '203.0.113.8', type: 'public' },
        ]),
      ),
      error(404, 'not_found', 'The resource you requested could not be found.'),
    );
    expect(await api.machine(TOKEN, '500000001')).toEqual({
      running: false,
      ipv4: null,
    });
    expect(await api.machine(TOKEN, '500000001')).toEqual({
      running: true,
      ipv4: '203.0.113.8',
    });
    expect(await api.machine(TOKEN, '500000001')).toBeNull();
    expect(sent[0].url).toBe(`${BASE}/droplets/500000001`);
  });

  it('deletes the Droplet and its firewall; gone counts as deleted', async () => {
    const { sent, api } = digitalocean(
      json(204),
      json(204),
      error(404, 'not_found', 'The resource you requested could not be found.'),
    );
    await api.deleteMachine(TOKEN, '500000001');
    await api.deleteFirewall(TOKEN, 'bb4b2611');
    await api.deleteFirewall(TOKEN, 'bb4b2611');
    expect(sent.map((s) => `${s.method} ${s.url}`)).toEqual([
      `DELETE ${BASE}/droplets/500000001`,
      `DELETE ${BASE}/firewalls/bb4b2611`,
      `DELETE ${BASE}/firewalls/bb4b2611`,
    ]);
  });
});
