import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches, MaxLength } from 'class-validator';
import { INTEGRATION_KINDS, type IntegrationKind } from './entities.js';

/** As the playbooks take it (playbook-contract.md): printable ASCII, no spaces. */
export const TOKEN = /^[!-~]+$/;

export class CloudflareTokenDto {
  @ApiProperty({
    description:
      'A Cloudflare API token with "Zone → DNS → Edit" on the zones of the team\'s domains. Tested before it is stored, and never shown again',
    writeOnly: true,
  })
  @IsString()
  @MaxLength(255)
  @Matches(TOKEN, {
    message:
      'token must be a Cloudflare API token: printable characters without spaces',
  })
  token: string;
}

/** A team's integration, without its token. */
export class IntegrationDto {
  @ApiProperty({ enum: INTEGRATION_KINDS }) kind: IntegrationKind;

  @ApiProperty({
    description:
      'When the last test ran: when the token was added or replaced, then at each Test',
  })
  testedAt: Date;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Cloudflare refused the token',
    description:
      "Why the last test failed, in plain words; null when it passed. Never the provider's own text or the token",
  })
  testError: string | null;

  @ApiProperty({
    type: [String],
    example: ['acme.com'],
    description:
      "Cloudflare: the zones the last test found, lower-case and sorted; empty when it failed, and always for Hetzner and DigitalOcean. Each domains run and update lists them again, and proves a domain that is a zone, or ends in .<zone>, through Cloudflare's DNS",
  })
  zones: string[];

  @ApiProperty({ description: 'When this token was added or replaced' })
  addedAt: Date;
}

export class ProviderTokenDto {
  @ApiProperty({
    description:
      "An API token of the provider, with read and write access: Hetzner Cloud's project token, or DigitalOcean's personal access token. Tested before it is stored, and never shown again",
    writeOnly: true,
  })
  @IsString()
  @MaxLength(255)
  @Matches(TOKEN, {
    message: 'token must be an API token: printable characters without spaces',
  })
  token: string;
}

/** A place machines are created in: Hetzner's location, DigitalOcean's region. */
export class RegionDto {
  @ApiProperty({
    example: 'fsn1',
    description:
      "The provider's id for it, given as `region` to create a server",
  })
  name: string;

  @ApiProperty({
    example: 'Falkenstein, DE',
    description: "For people: Hetzner's city and country, DigitalOcean's name",
  })
  label: string;
}

/** A machine size on sale in a region, with at least 2 GB of memory. */
export class SizeDto {
  @ApiProperty({
    example: 'cpx22',
    description: "The provider's id for it, given as `size` to create a server",
  })
  name: string;

  @ApiProperty({ example: 2 }) cpus: number;

  @ApiProperty({ example: 4096 }) memoryMb: number;

  @ApiProperty({ example: 80 }) diskGb: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 7.99,
    description:
      "A month's price in this region: Hetzner's before VAT, in euros; DigitalOcean's in dollars. Null when the provider gives none",
  })
  monthlyPrice: number | null;

  @ApiProperty({ type: String, nullable: true, example: 'EUR' })
  currency: string | null;
}
