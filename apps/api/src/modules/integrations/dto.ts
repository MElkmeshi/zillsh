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
      "Why the last test failed, in plain words; null when it passed. Never Cloudflare's own text or the token",
  })
  testError: string | null;

  @ApiProperty({
    type: [String],
    example: ['acme.com'],
    description:
      "Cloudflare: the zones the last test found, lower-case and sorted; empty when it failed. Each domains run and update lists them again, and proves a domain that is a zone, or ends in .<zone>, through Cloudflare's DNS",
  })
  zones: string[];

  @ApiProperty({ description: 'When this token was added or replaced' })
  addedAt: Date;
}
