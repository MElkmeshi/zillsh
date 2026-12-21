import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PageQuery } from '../../common/pagination.js';
import {
  BACKUP_FOLDER,
  SFTP_PATH,
  SFTP_USER,
} from '../../engine/rclone/rclone.js';
import { HOST } from '../../engine/ssh/rules.js';
import {
  ODOO_VERSIONS,
  type OdooVersion,
  REPOSITORY_KINDS,
  type RepositoryKind,
} from '../instances/entities.js';
import {
  type BackupStatus,
  STORAGE_KINDS,
  STORAGE_STATUSES,
  type StorageKind,
  type StorageStatus,
} from './entities.js';

const BACKUP_STATUSES: BackupStatus[] = [
  'queued',
  'running',
  'success',
  'failed',
];

/** One line of 1 to 1024 characters, none of them a control character. */
const PASSWORD = /^\P{Cc}{1,1024}$/u;

/** An S3-compatible storage's connection, as before M19. */
export class S3FieldsDto {
  @ApiProperty({ example: 'https://s3.eu-central-1.amazonaws.com' })
  @IsString()
  @MaxLength(300)
  @Matches(/^https?:\/\/[^\s/]+(:\d+)?\/?$/, {
    message: 'endpoint must be an http(s) URL with no path',
  })
  endpoint: string;

  @ApiProperty({ example: 'eu-central-1' })
  @IsString()
  @Length(1, 64)
  @Matches(/^[A-Za-z0-9._-]+$/, {
    message: 'region must be letters, digits, ".", "_" and "-"',
  })
  region: string;

  @ApiProperty({ example: 'acme-backups' })
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, {
    message: 'bucket must be a valid bucket name',
  })
  bucket: string;

  @ApiPropertyOptional({
    example: 'zill',
    description: 'Objects are stored under it',
  })
  @IsOptional()
  @IsString()
  @Matches(/^([A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*)?$/, {
    message: 'prefix must be a plain path without slashes at either end',
  })
  @MaxLength(200)
  prefix?: string;

  @ApiProperty()
  @IsString()
  @Length(1, 200)
  @Matches(/^\S+$/, { message: 'accessKey must have no spaces' })
  accessKey: string;

  @ApiPropertyOptional({
    description:
      'Required when the storage is added; left out, the stored one stays. Stored encrypted, never returned',
  })
  @IsOptional()
  @IsString()
  @Length(1, 400)
  @Matches(/^\S+$/, { message: 'secretKey must have no spaces' })
  secretKey?: string;
}

/** An SFTP storage: any SSH server, such as a Hetzner Storage Box or a NAS. */
export class SftpFieldsDto {
  @ApiProperty({ example: 'u123456.your-storagebox.de', maxLength: 253 })
  @IsString()
  @MaxLength(253)
  @Matches(HOST, { message: 'host must be a host name or an IP address' })
  host: string;

  @ApiPropertyOptional({ default: 22, minimum: 1, maximum: 65535 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(65535)
  port?: number;

  @ApiProperty({ example: 'u123456', maxLength: 64 })
  @IsString()
  @Matches(SFTP_USER, {
    message:
      'user must be letters, digits, ".", "_", "@" and "-", at most 64, not "-" first',
  })
  user: string;

  @ApiProperty({
    example: '/backups',
    maxLength: 300,
    description:
      'The folder backups go under, as the SFTP user sees it: absolute, or from the folder it logs in to (`backups`), or `/`',
  })
  @IsString()
  @MaxLength(300)
  @Matches(SFTP_PATH, {
    message:
      'path must be "/" or parts of letters, digits, ".", "_" and "-" separated by "/", with no "/" at the end and no part "." or ".."',
  })
  path: string;

  @ApiPropertyOptional({
    maxLength: 1024,
    description:
      "Logs in with it instead of the storage's key. One line without control characters. Stored encrypted, never returned",
  })
  @IsOptional()
  @IsString()
  @Matches(PASSWORD, {
    message: 'password must be one line of 1 to 1024 characters',
  })
  password?: string;
}

/** What an SFTP storage's edit may change. */
export class SftpChangeDto {
  @ApiPropertyOptional({
    maxLength: 253,
    description:
      'A new host or port forgets the recorded host key: test the connection again',
  })
  @IsOptional()
  @IsString()
  @MaxLength(253)
  @Matches(HOST, { message: 'host must be a host name or an IP address' })
  host?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 65535 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(65535)
  port?: number;

  @ApiPropertyOptional({ maxLength: 64 })
  @IsOptional()
  @IsString()
  @Matches(SFTP_USER, {
    message:
      'user must be letters, digits, ".", "_", "@" and "-", at most 64, not "-" first',
  })
  user?: string;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  @Matches(SFTP_PATH, {
    message:
      'path must be "/" or parts of letters, digits, ".", "_" and "-" separated by "/", with no "/" at the end and no part "." or ".."',
  })
  path?: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: 1024,
    description:
      "A password to log in with; null logs in with the storage's key again. Left out, it stays as it is",
  })
  @IsOptional()
  @IsString()
  @Matches(PASSWORD, {
    message: 'password must be one line of 1 to 1024 characters',
  })
  password?: string | null;
}

/** A folder on one of the team's ready servers, which instances on any server back up to over SFTP. */
export class ServerFolderFieldsDto {
  @ApiProperty({ format: 'uuid', description: 'Never changed' })
  @IsUUID()
  serverId: string;

  @ApiProperty({
    example: '/srv/zillsh-backups',
    maxLength: 300,
    description:
      "An absolute path, not `/`. It and every folder above it must be root's and writable by root alone, or the set-up run fails and says so",
  })
  @IsString()
  @MaxLength(300)
  @Matches(BACKUP_FOLDER, {
    message:
      'folder must be an absolute path other than "/", of parts of letters, digits, ".", "_" and "-", with no "/" at the end and no part "." or ".."',
  })
  folder: string;
}

export class ServerFolderChangeDto {
  @ApiPropertyOptional({
    maxLength: 300,
    description:
      'Sets the folder up again there, also after a failed set-up. 409 has_backups while it holds backups',
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  @Matches(BACKUP_FOLDER, {
    message:
      'folder must be an absolute path other than "/", of parts of letters, digits, ".", "_" and "-", with no "/" at the end and no part "." or ".."',
  })
  folder?: string;
}

class RetentionDto {
  @ApiPropertyOptional({ default: 7, minimum: 0, maximum: 365 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  keepDaily?: number;

  @ApiPropertyOptional({ default: 4, minimum: 0, maximum: 104 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(104)
  keepWeekly?: number;

  @ApiPropertyOptional({ default: 3, minimum: 0, maximum: 120 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(120)
  keepMonthly?: number;
}

const NAME = {
  minLength: 1,
  maxLength: 60,
  example: 'Storage Box',
  description: 'Unique in the team',
};

export class NewStorageDto extends RetentionDto {
  @ApiProperty(NAME)
  @IsString()
  @Length(1, 60)
  @Matches(/\S/, { message: 'name must not be blank' })
  name: string;

  @ApiProperty({
    enum: STORAGE_KINDS,
    description:
      'Its fields go in the object of the same name (`serverFolder` for `server_folder`); any other is 400',
  })
  @IsIn(STORAGE_KINDS)
  kind: StorageKind;

  @ApiPropertyOptional({
    description:
      "Make it the team's default. The team's first storage always is",
  })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @ApiPropertyOptional({ type: S3FieldsDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => S3FieldsDto)
  s3?: S3FieldsDto;

  @ApiPropertyOptional({ type: SftpFieldsDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => SftpFieldsDto)
  sftp?: SftpFieldsDto;

  @ApiPropertyOptional({ type: ServerFolderFieldsDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ServerFolderFieldsDto)
  serverFolder?: ServerFolderFieldsDto;
}

export class ChangeStorageDto extends RetentionDto {
  @ApiPropertyOptional(NAME)
  @IsOptional()
  @IsString()
  @Length(1, 60)
  @Matches(/\S/, { message: 'name must not be blank' })
  name?: string;

  @ApiPropertyOptional({
    description:
      'true makes it the default, in place of the one before: the instances that follow the default move with it. false is 409 on the default: make another one the default instead',
  })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @ApiPropertyOptional({
    type: S3FieldsDto,
    description:
      'Every field but secretKey; the storage must then take a test write, else 422',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => S3FieldsDto)
  s3?: S3FieldsDto;

  @ApiPropertyOptional({ type: SftpChangeDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => SftpChangeDto)
  sftp?: SftpChangeDto;

  @ApiPropertyOptional({ type: ServerFolderChangeDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ServerFolderChangeDto)
  serverFolder?: ServerFolderChangeDto;
}

export class RemoveStorageDto {
  @ApiPropertyOptional({
    default: false,
    description:
      "Delete the backups it holds too, files and records. Without it, a storage that holds backups isn't removed (409 has_backups)",
  })
  @IsOptional()
  @IsBoolean()
  deleteBackups?: boolean;
}

export class S3DetailsDto {
  @ApiProperty() endpoint: string;
  @ApiProperty() region: string;
  @ApiProperty() bucket: string;
  @ApiProperty() prefix: string;
  @ApiProperty() accessKey: string;
}

export class SftpDetailsDto {
  @ApiProperty() host: string;
  @ApiProperty() port: number;
  @ApiProperty() user: string;
  @ApiProperty() path: string;

  @ApiProperty({
    enum: ['key', 'password'],
    description:
      "`key`: the storage's own key, whose public part `GET …/public-key` gives. `password`: the password set",
  })
  auth: 'key' | 'password';

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'SHA256:…',
    description:
      'The recorded host key, checked on every connection. Null until the first successful test records it',
  })
  hostKeyFingerprint: string | null;
}

export class ServerFolderDetailsDto {
  @ApiProperty({ format: 'uuid' }) serverId: string;
  @ApiProperty() serverName: string;
  @ApiProperty({ example: '/srv/zillsh-backups' }) folder: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '/backups',
    description:
      'Where backups go, as the SFTP user sees it, once the folder is set up',
  })
  path: string | null;
}

export class StorageDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty({ example: 'Backups' }) name: string;
  @ApiProperty({ enum: STORAGE_KINDS }) kind: StorageKind;

  @ApiProperty({
    description:
      'Instances without a storage of their own back up here. One per team',
  })
  isDefault: boolean;

  @ApiProperty({
    enum: STORAGE_STATUSES,
    description:
      '`ready`: backups can go to it. `untested`: an SFTP storage before its first successful test. `setting_up`, `removing`: a server folder while its run is queued or running. `failed`: a server folder whose last run failed',
  })
  status: StorageStatus;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      "A server folder's latest backup_folder run, on its server; null for the others",
  })
  runId: string | null;

  @ApiProperty({ type: S3DetailsDto, nullable: true })
  s3: S3DetailsDto | null;

  @ApiProperty({ type: SftpDetailsDto, nullable: true })
  sftp: SftpDetailsDto | null;

  @ApiProperty({ type: ServerFolderDetailsDto, nullable: true })
  serverFolder: ServerFolderDetailsDto | null;

  @ApiProperty() keepDaily: number;
  @ApiProperty() keepWeekly: number;
  @ApiProperty() keepMonthly: number;

  @ApiProperty({ description: 'How many backups it holds, any status' })
  backups: number;

  @ApiProperty() createdAt: Date;
}

export class StorageTestDto {
  @ApiProperty() ok: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Why not, in plain words; null when ok',
  })
  error: string | null;

  @ApiProperty({
    type: StorageDto,
    description:
      'The storage after the test: its host key, if this one recorded it',
  })
  storage: StorageDto;
}

export class PublicKeyDto {
  @ApiProperty({
    example: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5… zill',
    description:
      'One authorized_keys line: add it to the SFTP account. A server folder installs it itself',
  })
  publicKey: string;
}

export class StorageRemovalDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'A server folder: the backup_folder run that takes it down; the storage is `removing` until it succeeds, then gone. Null for the others, removed at once',
  })
  runId: string | null;
}

export class StorageConflictDto {
  @ApiProperty({ example: 409 }) statusCode: number;
  @ApiProperty() message: string;

  @ApiProperty({
    enum: ['picked', 'default', 'has_backups', 'busy'],
    description:
      '`picked`: instances pick it (`instances`). `default`: the default, while other storages exist. `has_backups`: it holds backups (`backups`) and deleteBackups is off. `busy`: a backup to it, or its own run, is queued or running',
  })
  code: 'picked' | 'default' | 'has_backups' | 'busy';

  @ApiPropertyOptional({
    description: 'With picked: the instances that pick it',
    type: 'array',
    items: {
      type: 'object',
      properties: { id: { type: 'string' }, name: { type: 'string' } },
    },
  })
  instances?: { id: string; name: string }[];

  @ApiPropertyOptional({ description: 'With has_backups: how many it holds' })
  backups?: number;
}

export class BackupDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Null once the instance is removed',
  })
  instanceId: string | null;

  @ApiProperty({
    example: 'shop',
    description: "The instance's name, kept after it is removed",
  })
  name: string;

  @ApiProperty({
    description: "The instance's host name when it was backed up",
  })
  hostname: string;

  @ApiProperty({ format: 'uuid', description: 'The storage that holds it' })
  storageId: string;

  @ApiProperty({ example: 'Backups', description: "Its storage's name" })
  storageName: string;

  @ApiProperty({ enum: ['scheduled', 'manual'] })
  kind: 'scheduled' | 'manual';

  @ApiProperty({
    description:
      'Its contents: true, the database and the filestore; false, the database only (decision 0015). Scheduled backups and final ones are always true',
  })
  filestore: boolean;

  @ApiProperty({
    type: String,
    enum: ODOO_VERSIONS,
    nullable: true,
    description:
      "The instance's Odoo version, as recorded when the backup was queued. Null for some backups from before T-124",
  })
  odooVersion: OdooVersion | null;

  @ApiProperty({ enum: BACKUP_STATUSES })
  status: BackupStatus;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  runId: string | null;

  @ApiProperty({ type: Number, nullable: true })
  databaseBytes: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Null until it succeeded, and always for a database-only one',
  })
  filestoreBytes: number | null;

  @ApiProperty()
  createdAt: Date;
}

export class BackUpDto {
  @ApiPropertyOptional({
    default: true,
    description:
      "false: the database only, as Odoo's database manager backs up without the filestore. Restored into an instance, it keeps that instance's own filestore",
  })
  @IsOptional()
  @IsBoolean()
  filestore?: boolean;
}

export class BackupRepositoryDto {
  @ApiProperty({ example: 'acme/addons' }) name: string;

  @ApiProperty({ example: 'git@github.com:acme/addons.git' }) url: string;

  @ApiProperty({ enum: REPOSITORY_KINDS }) kind: RepositoryKind;

  @ApiProperty({ example: 'main' }) branch: string;

  @ApiProperty({
    description:
      "The full commit the backup's instance last deployed, which the new instance deploys; '' for the branch's head",
  })
  commit: string;

  @ApiProperty({
    description:
      'No repository of the team has this SSH URL any more, so no deploy key: it is left out. Attach it afterwards. An HTTPS one is never missing: it needs no key',
  })
  missing: boolean;
}

/** What a new instance from a backup would get: GET …/backups/:backupId/instance. */
export class BackupInstanceDto {
  @ApiProperty({ format: 'uuid' }) backupId: string;

  @ApiProperty({
    type: String,
    enum: ODOO_VERSIONS,
    nullable: true,
    description:
      "Its Odoo version, which the new instance runs. Null only for an old backup whose instance is removed: POST /instances must then name one in odooVersion, which the run checks once the backup's database is unpacked",
  })
  odooVersion: OdooVersion | null;

  @ApiProperty({
    description:
      'false: database only. The new instance starts with an empty filestore: attachments will be missing',
  })
  filestore: boolean;

  @ApiProperty({
    description:
      "false: a backup from before T-124, which recorded nothing. Its instance's version, repositories at their deployed commits and settings are taken as they are now, if it still exists; else nothing",
  })
  recorded: boolean;

  @ApiProperty({
    type: [BackupRepositoryDto],
    description:
      'Its repositories in addons path order, each at the recorded commit. The missing ones are left out',
  })
  repositories: BackupRepositoryDto[];

  @ApiProperty({
    description:
      'It brings odoo.conf lines or a requirements.txt of its own, which the new instance gets',
  })
  settings: boolean;
}

export class ExportDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'The backup_export run: the one queued now, the one already queued or running, or, once built, the one that built it (null if that run is gone)',
  })
  runId: string | null;

  @ApiProperty({
    description:
      'true: odoo.zip is built (200), and GET …/download links to it. false: it is being built (202)',
  })
  built: boolean;
}

export class RestoreDto {
  @ApiProperty({
    example: 'k3x9m2pa',
    description: 'The instance to restore into',
  })
  @IsString()
  @Matches(/^[a-z0-9]{8}$/)
  instanceId: string;

  @ApiProperty({
    description: "The target instance's host name, typed to confirm",
  })
  @IsString()
  @MaxLength(253)
  confirm: string;
}

export class DownloadDto {
  @ApiProperty({
    description:
      "database.dump, pg_dump's custom format, which Odoo's database manager also restores. S3: a pre-signed URL. SFTP and server folders: the API's own path that streams the file, `/teams/…/backups/:backupId/files/database.dump`, to put after the API's base (the dashboard's `/api`)",
  })
  database: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'As database, for filestore.tar.gz. Null for a database-only backup',
  })
  filestore: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      "As database, for odoo.zip: Odoo's own backup (dump.sql, filestore/, manifest.json), which Odoo's database manager and odoo.sh restore. Null until POST …/export built it, and always for a database-only backup",
  })
  zip: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: "odoo.zip's size once built",
  })
  zipBytes: number | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'The latest backup_export run: its log is GET /teams/:teamId/servers/:serverId/runs/:runId. Null before the first',
  })
  zipRunId: string | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'The server zipRunId runs on',
  })
  zipServerId: string | null;

  @ApiProperty({
    description: 'zipRunId is queued or running: odoo.zip is being built',
  })
  zipBuilding: boolean;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      "S3: the links' lifetime, 900 seconds. Null for the API's paths, which take the session",
  })
  expiresInSeconds: number | null;

  @ApiProperty({
    description:
      "true: the links are the API's paths, streamed through it from an SFTP storage or a server folder",
  })
  streamed: boolean;
}

export class QueuedRunDto {
  @ApiProperty({ format: 'uuid' })
  runId: string;
}

export class BackupsQuery extends PageQuery {
  @ApiPropertyOptional({
    example: 'a1b2c3d4',
    description: "The instance's backups",
  })
  @IsOptional()
  @Matches(/^[a-z0-9]{8}$/, { message: 'instanceId is not an instance id' })
  instanceId?: string;

  @ApiPropertyOptional({ enum: BACKUP_STATUSES })
  @IsOptional()
  @IsIn(BACKUP_STATUSES)
  status?: BackupStatus;
}
