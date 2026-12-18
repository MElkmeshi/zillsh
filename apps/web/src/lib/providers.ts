import type { components } from "@/lib/api/schema";

// The providers a team creates servers at (decision 0012, M23), as the dashboard words them.

export type Provider = components["schemas"]["CreateServerDto"]["provider"];
export type Region = components["schemas"]["RegionDto"];
export type Size = components["schemas"]["SizeDto"];

/** In the order the dashboard lists them. */
export const PROVIDERS: Provider[] = ["hetzner", "digitalocean"];

/** "Hetzner", as the API's messages name it: "Create on Hetzner", "the machine at Hetzner". */
export const PROVIDER_NAMES: Record<Provider, string> = { hetzner: "Hetzner", digitalocean: "DigitalOcean" };

/** The product's full name, for Integrations' section titles. */
export const PROVIDER_TITLES: Record<Provider, string> = { hetzner: "Hetzner Cloud", digitalocean: "DigitalOcean" };

/**
 * Where each makes its tokens. Hetzner's are per project, made in the project's
 * Security → API tokens, so the link opens the Console's projects.
 */
export const PROVIDER_TOKENS_URLS: Record<Provider, string> = {
  hetzner: "https://console.hetzner.com/projects",
  digitalocean: "https://cloud.digitalocean.com/account/api/tokens",
};

/** The access the token needs, as each provider's token form names it. */
export const PROVIDER_SCOPES: Record<Provider, string> = {
  hetzner: "Read & Write",
  digitalocean: "Write",
};

/** Whether an integration's kind is a provider's, not Cloudflare's. */
export function isProvider(kind: string): kind is Provider {
  return (PROVIDERS as string[]).includes(kind);
}

/** "4 GB", "1.5 GB": memory as providers sell it. */
function gigabytes(megabytes: number): string {
  const gb = megabytes / 1024;
  return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`;
}

/** "€7.99 a month", "$24 a month", or null when the provider gives no price. */
export function monthlyPrice(size: Pick<Size, "monthlyPrice" | "currency">): string | null {
  if (size.monthlyPrice === null || !size.currency) return null;
  const price = new Intl.NumberFormat("en", {
    style: "currency",
    currency: size.currency,
    minimumFractionDigits: Number.isInteger(size.monthlyPrice) ? 0 : 2,
  }).format(size.monthlyPrice);
  return `${price} a month`;
}

/** One size on one line: "cpx22: 2 CPUs, 4 GB memory, 80 GB disk, €7.99 a month". */
export function sizeText(size: Size): string {
  const parts = [
    `${size.cpus} ${size.cpus === 1 ? "CPU" : "CPUs"}`,
    `${gigabytes(size.memoryMb)} memory`,
    `${size.diskGb} GB disk`,
    monthlyPrice(size) ?? "price not given",
  ];
  return `${size.name}: ${parts.join(", ")}`;
}
