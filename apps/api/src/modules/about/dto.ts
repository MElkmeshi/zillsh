import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, Matches } from 'class-validator';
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
      'How Zillsh is installed: with Docker, without it (native), on Kubernetes with the Helm chart, or a development stack',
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

export const UPDATER_STATES = ['running', 'succeeded', 'failed'] as const;
export type UpdaterState = (typeof UPDATER_STATES)[number];

/** The host updater's status.json (decision 0012, M20 point 5), as it wrote it. */
export class UpdaterStatusDto {
  @ApiProperty({ enum: UPDATER_STATES })
  state: UpdaterState;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'v0.12.0',
    description:
      'The release it updates, or updated, to. Null when the request named none',
  })
  version: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'v0.11.0',
    description: 'What ran when it started',
  })
  from: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: '2026-12-14T17:52:21Z',
  })
  startedAt: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: '2026-12-14T17:54:03Z',
    description: 'Null while running',
  })
  finishedAt: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'One line for the dashboard, never a secret. It may name the backup it made and the installer log',
  })
  message: string | null;
}

/** Zillsh's own update: the newest release, and whether this user may ask for it. */
export class ZillshUpdateDto {
  @ApiProperty({
    example: '0.11.0',
    description:
      "Zillsh's running version, as GET /about has it: the root package.json's, without a v",
  })
  version: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'v0.12.0',
    description:
      "The newest release, a vX.Y.Z tag of Zillsh's repository, as the last successful check found it. Null before the first check, when the check is off, when the repository has no release, and for a user who is neither the first account nor an owner or admin of any team",
  })
  latest: string | null;

  @ApiProperty({
    type: Date,
    nullable: true,
    description:
      'When the last successful check ran. Null when latest is unknown: before the first check, when the check is off, or hidden from this user',
  })
  checkedAt: Date | null;

  @ApiProperty({
    type: Boolean,
    nullable: true,
    description:
      'Whether latest is newer than the running version: "Update available". Null when latest is unknown, as for checkedAt',
  })
  updateAvailable: boolean | null;

  @ApiProperty({
    description:
      "Whether this install can update itself: its host updater's folder (ZILL_UPDATE_DIR) exists and the API can write to it. False in development, with Docker without the installer, and always on Kubernetes, where helm upgrade updates it",
  })
  updatable: boolean;

  @ApiProperty({
    description:
      'Whether this user may press Update: only the first account, the oldest account still there, may',
  })
  mayUpdate: boolean;

  @ApiProperty({
    type: UpdaterStatusDto,
    nullable: true,
    description:
      "The updater's last status.json: the update running, or the last one, which stays until the next. Null when there is none, and hidden as latest is",
  })
  status: UpdaterStatusDto | null;
}

export class RequestZillshUpdateDto {
  @ApiProperty({
    example: 'v0.12.0',
    description:
      "The release to update to: the newest, GET /about/update's latest, and newer than the running version",
  })
  @IsString()
  @Matches(/^v\d+\.\d+\.\d+$/, { message: 'version must be a release, vX.Y.Z' })
  version: string;
}

/** request.json, as the API wrote it for the updater. */
export class ZillshUpdateRequestDto {
  @ApiProperty({ example: 'v0.12.0' })
  version: string;

  @ApiProperty({ format: 'uuid', description: 'The first account' })
  requestedBy: string;

  @ApiProperty({ type: String, format: 'date-time' })
  requestedAt: string;
}
