// Hetzner Cloud's API, as Zillsh uses it (decision 0012, M23), at
// ZILL_HETZNER_API_URL: https://docs.hetzner.cloud/reference/cloud. Errors are
// {"error": {"code", "message", "details"}}; lists page by
// meta.pagination.next_page, at most 50 a page.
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
  sleep,
} from './cloud-provider.js';

const NAME = 'Hetzner';
/** By name: Hetzner picks the image of the server type's architecture, x86 or arm. */
export const HETZNER_IMAGE = 'ubuntu-24.04';
/** A firewall still applied to a server just deleted: tried this many times. */
const FIREWALL_TRIES = 10;

const ANYWHERE = ['0.0.0.0/0', '::/0'];
/** In: SSH, HTTP and HTTPS. Without `out` rules, Hetzner lets every outbound packet through. */
export const HETZNER_RULES = [22, 80, 443].map((port) => ({
  direction: 'in',
  protocol: 'tcp',
  port: String(port),
  source_ips: ANYWHERE,
}));

const readError: ErrorReader = (body) => ({
  code: field(body, 'error', 'code'),
  message: field(body, 'error', 'message'),
});

const id = (value: unknown) => {
  if (typeof value !== 'number' && typeof value !== 'string')
    throw notUnderstood(NAME);
  return String(value);
};

export class Hetzner implements CloudProvider {
  readonly kind = 'hetzner';
  readonly firewallFirst = true;

  constructor(private readonly options: ProviderOptions) {}

  async testToken(token: string): Promise<void> {
    await this.list(token, 'locations');
  }

  async regions(token: string): Promise<Region[]> {
    return (await this.list(token, 'locations')).flatMap((location) => {
      const name = field(location, 'name');
      if (typeof name !== 'string' || !name) return [];
      const city = field(location, 'city');
      const country = field(location, 'country');
      const description = field(location, 'description');
      const label =
        typeof city === 'string' && typeof country === 'string'
          ? `${city}, ${country}`
          : typeof description === 'string'
            ? description
            : name;
      return [{ name, label }];
    });
  }

  async sizes(token: string, region: string): Promise<Size[]> {
    const sizes: Size[] = [];
    for (const type of await this.list(token, 'server_types')) {
      const name = field(type, 'name');
      const memory = field(type, 'memory'); // GB
      const cores = field(type, 'cores');
      const disk = field(type, 'disk');
      if (
        typeof name !== 'string' ||
        typeof memory !== 'number' ||
        typeof cores !== 'number' ||
        typeof disk !== 'number'
      )
        continue;
      if (field(type, 'deprecation') || field(type, 'deprecated') === true)
        continue;
      if (memory * 1024 < MIN_MEMORY_MB) continue;
      // Where it is sold, and not sold out; older answers list only prices.
      const locations = field(type, 'locations');
      const sold = Array.isArray(locations)
        ? locations.some(
            (l) =>
              field(l, 'name') === region &&
              field(l, 'available') !== false &&
              !field(l, 'deprecation'),
          )
        : undefined;
      const prices = field(type, 'prices');
      const price = Array.isArray(prices)
        ? prices.find((p) => field(p, 'location') === region)
        : undefined;
      if (sold === false || (sold === undefined && !price)) continue;
      const net = Number(field(price, 'price_monthly', 'net'));
      sizes.push({
        name,
        cpus: cores,
        memoryMb: Math.round(memory * 1024),
        diskGb: disk,
        // Hetzner's price before VAT, in euros.
        monthlyPrice: Number.isFinite(net) ? Math.round(net * 100) / 100 : null,
        currency: Number.isFinite(net) ? 'EUR' : null,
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
      rules: HETZNER_RULES,
      ...(machineId
        ? { apply_to: [{ type: 'server', server: { id: Number(machineId) } }] }
        : {}),
    });
    if (answer.status === 409)
      throw new ProviderError(`Hetzner already has a firewall named ${name}`);
    const body = expectOk(NAME, 'the firewall', answer, readError, token);
    return id(field(body, 'firewall', 'id'));
  }

  async createMachine(token: string, machine: NewMachine): Promise<string> {
    const answer = await this.call('POST', '/servers', token, {
      name: machine.name,
      server_type: machine.size,
      location: machine.region,
      image: HETZNER_IMAGE,
      user_data: machine.userData,
      start_after_create: true,
      ...(machine.firewallId
        ? { firewalls: [{ firewall: Number(machine.firewallId) }] }
        : {}),
    });
    // The answer holds a root password (no SSH key is given): read its id only.
    if (answer.status === 409)
      throw new ProviderError(
        `Hetzner already has a server named ${machine.name}`,
      );
    if (answer.status === 412)
      throw new ProviderError(
        `Hetzner has no ${machine.size} left in ${machine.region} for now: try another size or region`,
      );
    if (answer.status === 403 && readError(answer.body).code !== 'forbidden')
      throw new ProviderError(
        "Hetzner refused the server: the project's limit of servers is reached",
      );
    const body = expectOk(NAME, 'the server', answer, readError, token);
    return id(field(body, 'server', 'id'));
  }

  async machine(
    token: string,
    machineId: string,
  ): Promise<MachineState | null> {
    const answer = await this.call(
      'GET',
      `/servers/${encodeURIComponent(machineId)}`,
      token,
    );
    if (answer.status === 404) return null;
    const server = field(
      expectOk(NAME, 'reading the server', answer, readError, token),
      'server',
    );
    const status = field(server, 'status');
    if (typeof status !== 'string') throw notUnderstood(NAME);
    const ip = field(server, 'public_net', 'ipv4', 'ip');
    return {
      running: status === 'running',
      ipv4: typeof ip === 'string' && ip ? ip : null,
    };
  }

  async deleteMachine(token: string, machineId: string): Promise<void> {
    const answer = await this.call(
      'DELETE',
      `/servers/${encodeURIComponent(machineId)}`,
      token,
    );
    if (answer.status !== 404)
      expectOk(
        NAME,
        `to delete the server ${machineId}`,
        answer,
        readError,
        token,
      );
  }

  /** A firewall is in use until its server's deletion detached it: tried again for a while. */
  async deleteFirewall(token: string, firewallId: string): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      const answer = await this.call(
        'DELETE',
        `/firewalls/${encodeURIComponent(firewallId)}`,
        token,
      );
      if (answer.status === 404) return;
      if (
        answer.status === 422 &&
        readError(answer.body).code === 'resource_in_use' &&
        attempt < FIREWALL_TRIES
      ) {
        await sleep(this.options.retryDelayMs ?? 3000);
        continue;
      }
      expectOk(
        NAME,
        `to delete the firewall ${firewallId}`,
        answer,
        readError,
        token,
      );
      return;
    }
  }

  private call(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    token: string,
    body?: object,
  ): Promise<Answer> {
    return request(NAME, this.options, method, path, token, body);
  }

  /** Every page of a list. */
  private async list(
    token: string,
    key: 'locations' | 'server_types',
  ): Promise<unknown[]> {
    const items: unknown[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const answer = await this.call(
        'GET',
        `/${key}?page=${page}&per_page=50`,
        token,
      );
      if (answer.status === 403)
        throw new ProviderError(`${NAME} refused the token`);
      const body = expectOk(NAME, `the ${key}`, answer, readError, token);
      const found = body[key];
      if (!Array.isArray(found)) throw notUnderstood(NAME);
      items.push(...(found as unknown[]));
      if (typeof field(body, 'meta', 'pagination', 'next_page') !== 'number')
        break;
    }
    return items;
  }
}
