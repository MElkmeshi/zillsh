import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import { INSTALL_MODES, type InstallMode } from '../../config/config.js';

export class AboutQueryDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      "The current team: the answer counts its servers and instances. Another team's id is 404",
  })
  @IsOptional()
  @IsUUID()
  teamId?: string;
}

export class PackageDto {
  @ApiProperty({ example: '@nestjs/core' })
  name: string;

  @ApiProperty({ example: '12.0.1' })
  version: string;

  @ApiProperty({
    example: 'MIT',
    description:
      "Its license as its package.json says, an SPDX expression or 'Unknown'",
  })
  license: string;
}

export class ServerToolDto {
  @ApiProperty({ example: 'Odoo' })
  name: string;

  @ApiProperty({ example: 'LGPL-3.0', description: 'An SPDX expression' })
  license: string;

  @ApiProperty({ example: 'https://github.com/odoo/odoo' })
  url: string;
}

/** What the About page shows: never a path, a host name or a secret. */
export class AboutDto {
  @ApiProperty({
    example: '0.1.0',
    description: "Zillsh's version, from the root package.json",
  })
  version: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'a5c1cd1',
    description:
      'The short git commit Zillsh was built from. Null in development, or when the build was not given one',
  })
  commit: string | null;

  @ApiProperty({
    type: Date,
    nullable: true,
    description: 'When the API was built. Null in development',
  })
  builtAt: Date | null;

  @ApiProperty({
    enum: INSTALL_MODES,
    description:
      'How Zillsh is installed: with Docker, without it (native), or a development stack',
  })
  mode: InstallMode;

  @ApiProperty({ example: '26.14.0', description: "The API's Node.js" })
  node: string;

  @ApiProperty({
    example: '18.7',
    description: "Zillsh's own PostgreSQL, the control plane's database",
  })
  postgres: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '8.12.1',
    description: "Zillsh's Redis. Null when it does not answer",
  })
  redis: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2.22.1',
    description:
      'The ansible-core that runs the playbooks. Null when it cannot be run',
  })
  ansibleCore: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: "The current team's servers. Null without teamId",
  })
  servers: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: "The current team's instances. Null without teamId",
  })
  instances: number | null;

  @ApiProperty({
    type: [PackageDto],
    description:
      'Every package the API ships in production, by name, as its build listed them (scripts/build-info.mjs). Empty without that list, as in a test run',
  })
  packages: PackageDto[];

  @ApiProperty({
    type: [ServerToolDto],
    description:
      "What Zillsh installs on the servers it manages, with each one's license (infra/ansible/server-tools.yml)",
  })
  serverTools: ServerToolDto[];
}
