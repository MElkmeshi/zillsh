// DigitalOcean's API v2, as Zillsh uses it (decision 0012, M23), at
// ZILL_DIGITALOCEAN_API_URL: https://docs.digitalocean.com/reference/api/digitalocean/.
// Errors are {"id", "message"}; lists page by `page` and `per_page` (at most
// 200), with links.pages.next while more follow.
import {
  type Answer,
  byPrice,
  type CloudProvider,
  type ErrorReader,
  expectOk,
  field,
  type MachineState,
  MAX_PAGES,
  MIN_MEMORY_MB,
  type NewMachine,
  notUnderstood,
  ProviderError,
  type ProviderOptions,
  type Region,
  request,
  type Size,
} from './cloud-provider.js';

const NAME = 'DigitalOcean';
export const DIGITALOCEAN_IMAGE = 'ubuntu-24-04-x64';

const ANYWHERE = { addresses: ['0.0.0.0/0', '::/0'] };
/** In: SSH, HTTP and HTTPS. */
export const DIGITALOCEAN_INBOUND = [22, 80, 443].map((port) => ({
  protocol: 'tcp',
  ports: String(port),
  sources: ANYWHERE,
}));
/** Out: everything. A DigitalOcean firewall drops what no outbound rule lets through, apt and PyPI included. */
export const DIGITALOCEAN_OUTBOUND = [
  { protocol: 'tcp', ports: 'all', destinations: ANYWHERE },
  { protocol: 'udp', ports: 'all', destinations: ANYWHERE },
  { protocol: 'icmp', destinations: ANYWHERE },
];

const readError: ErrorReader = (body) => ({
  code: field(body, 'id'),
  message: field(body, 'message'),
});

const id = (value: unknown) => {
  if (typeof value !== 'number' && typeof value !== 'string')
    throw notUnderstood(NAME);
  return String(value);
};

export class DigitalOcean implements CloudProvider {
  readonly kind = 'digitalocean';
  readonly firewallFirst = false;

  constructor(private readonly options: ProviderOptions) {}

  async testToken(token: string): Promise<void> {
    const answer = await this.call('GET', '/account', token);
    if (answer.status !== 200 || !field(answer.body, 'account'))
      throw new ProviderError(`${NAME} refused the token`);
  }

  async regions(token: string): Promise<Region[]> {
    return (await this.list(token, 'regions')).flatMap((region) => {
      const slug = field(region, 'slug');
      const name = field(region, 'name');
      if (typeof slug !== 'string' || !slug) return [];
      // Listed, but closed to new Droplets.
      if (field(region, 'available') === false) return [];
      return [{ name: slug, label: typeof name === 'string' ? name : slug }];
    });
  }

  async sizes(token: string, region: string): Promise<Size[]> {
    const sizes: Size[] = [];
    for (const size of await this.list(token, 'sizes')) {
      const slug = field(size, 'slug');
      const memory = field(size, 'memory'); // MB
      const vcpus = field(size, 'vcpus');
      const disk = field(size, 'disk');
      const regions = field(size, 'regions');
      if (
        typeof slug !== 'string' ||
        typeof memory !== 'number' ||
        typeof vcpus !== 'number' ||
        typeof disk !== 'number' ||
        !Array.isArray(regions)
      )
        continue;
      if (field(size, 'available') === false) continue;
      if (memory < MIN_MEMORY_MB || !regions.includes(region)) continue;
      const price = field(size, 'price_monthly');
      sizes.push({
        name: slug,
        cpus: vcpus,
        memoryMb: memory,
        diskGb: disk,
        monthlyPrice: typeof price === 'number' ? price : null,
        currency: typeof price === 'number' ? 'USD' : null,
      });
    }
    return sizes.sort(byPrice);
  }

  async createFirewall(
    token: string,
    name: string,
    machineId: string | null,
  ): Promise<string> {
    const answer = await this.call('POST', '/firewalls', token, {
      name,
      inbound_rules: DIGITALOCEAN_INBOUND,
      outbound_rules: DIGITALOCEAN_OUTBOUND,
      droplet_ids: machineId ? [Number(machineId)] : [],
    });
    const body = expectOk(NAME, 'the firewall', answer, readError, token);
    return id(field(body, 'firewall', 'id'));
  }

  async createMachine(token: string, machine: NewMachine): Promise<string> {
    const answer = await this.call('POST', '/droplets', token, {
      name: machine.name,
      region: machine.region,
      size: machine.size,
      image: DIGITALOCEAN_IMAGE,
      user_data: machine.userData,
    });
    const body = expectOk(NAME, 'the Droplet', answer, readError, token);
    return id(field(body, 'droplet', 'id'));
  }

  async machine(
    token: string,
    machineId: string,
  ): Promise<MachineState | null> {
    const answer = await this.call(
      'GET',
      `/droplets/${encodeURIComponent(machineId)}`,
      token,
    );
    if (answer.status === 404) return null;
    const droplet = field(
      expectOk(NAME, 'reading the Droplet', answer, readError, token),
      'droplet',
    );
    const status = field(droplet, 'status');
    if (typeof status !== 'string') throw notUnderstood(NAME);
    // A private address comes first: the public one is picked by its type.
    const v4 = field(droplet, 'networks', 'v4');
    const ip = Array.isArray(v4)
      ? field(
          v4.find((n) => field(n, 'type') === 'public'),
          'ip_address',
        )
      : undefined;
    return {
      running: status === 'active',
      ipv4: typeof ip === 'string' && ip ? ip : null,
    };
  }

  async deleteMachine(token: string, machineId: string): Promise<void> {
    const answer = await this.call(
      'DELETE',
      `/droplets/${encodeURIComponent(machineId)}`,
      token,
    );
    if (answer.status !== 404)
      expectOk(
        NAME,
        `to delete the Droplet ${machineId}`,
        answer,
        readError,
        token,
      );
  }

  async deleteFirewall(token: string, firewallId: string): Promise<void> {
    const answer = await this.call(
      'DELETE',
      `/firewalls/${encodeURIComponent(firewallId)}`,
      token,
    );
    if (answer.status !== 404)
      expectOk(
        NAME,
        `to delete the firewall ${firewallId}`,
        answer,
        readError,
        token,
      );
  }

  private call(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    token: string,
    body?: object,
  ): Promise<Answer> {
    return request(NAME, this.options, method, path, token, body);
  }

  /**
   * Every page of a list, 200 a page. The next page is asked by its number:
   * links.pages.next is never followed, so the token goes nowhere else.
   */
  private async list(
    token: string,
    key: 'regions' | 'sizes',
  ): Promise<unknown[]> {
    const items: unknown[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const answer = await this.call(
        'GET',
        `/${key}?page=${page}&per_page=200`,
        token,
      );
      if (answer.status === 403)
        throw new ProviderError(`${NAME} refused the token`);
      const body = expectOk(NAME, `the ${key}`, answer, readError, token);
      const found = body[key];
      if (!Array.isArray(found)) throw notUnderstood(NAME);
      items.push(...(found as unknown[]));
      if (!field(body, 'links', 'pages', 'next') || !found.length) break;
    }
    return items;
  }
}
