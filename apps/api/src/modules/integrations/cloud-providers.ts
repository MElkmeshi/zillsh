import { Injectable } from '@nestjs/common';
import { loadConfig } from '../../config/config.js';
import type { CloudProvider, ProviderKind } from './cloud-provider.js';
import { DigitalOcean } from './digitalocean.js';
import { Hetzner } from './hetzner.js';

/** The providers at ZILL_HETZNER_API_URL and ZILL_DIGITALOCEAN_API_URL. */
@Injectable()
export class CloudProviders {
  private readonly providers: Record<ProviderKind, CloudProvider>;

  constructor() {
    const config = loadConfig();
    this.providers = {
      hetzner: new Hetzner({ baseUrl: config.hetznerApiUrl }),
      digitalocean: new DigitalOcean({ baseUrl: config.digitaloceanApiUrl }),
    };
  }

  get(kind: ProviderKind): CloudProvider {
    return this.providers[kind];
  }
}
