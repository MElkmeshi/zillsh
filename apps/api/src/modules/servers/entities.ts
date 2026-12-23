import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import type { ProviderKind } from '../integrations/cloud-provider.js';
import { Team } from '../teams/entities.js';
import { User } from '../users/user.entity.js';

/** `creating`: Zillsh is creating its machine at a provider (M23), before the bootstrap. */
export type ServerStatus =
  'new' | 'creating' | 'bootstrapping' | 'ready' | 'unreachable' | 'failed';

/** The run that creates a server's machine at a provider: no playbook, its steps in the log. */
export const SERVER_CREATE_RUN = 'server_create';
/** The run that checks the cluster Zillsh runs in: no playbook, its checks as steps in the log. */
export const CLUSTER_CHECK_RUN = 'cluster_check';
export type RunStatus = 'queued' | 'running' | 'success' | 'failed';
export const ACTIVE_RUN: RunStatus[] = ['queued', 'running'];

/** `ssh`: a machine Zillsh reaches over SSH. `cluster`: the Kubernetes cluster it runs in (decision 0017). */
export type ServerKind = 'ssh' | 'cluster';

@Entity('servers')
// The machine Zillsh runs on is managed by one team at a time.
@Index('UQ_servers_this_server', ['thisServer'], {
  unique: true,
  where: 'this_server',
})
// So is the cluster it runs in.
@Index('UQ_servers_cluster', ['kind'], {
  unique: true,
  where: "kind = 'cluster'",
})
@Check(
  'CHK_servers_kind',
  "kind = 'cluster' OR (kind = 'ssh' AND host IS NOT NULL AND ssh_user IS NOT NULL AND private_key IS NOT NULL AND public_key IS NOT NULL)",
)
export class Server {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'team_id' })
  teamId: string;

  // RESTRICT: a team cannot be deleted while it still has servers.
  @ManyToOne(() => Team, { onDelete: 'RESTRICT', nullable: false })
  @JoinColumn({ name: 'team_id' })
  team: Relation<Team>;

  @Column()
  name: string;

  @Column({ type: 'varchar', length: 16, default: 'ssh' })
  kind: ServerKind;

  /** Null, as the user and the key pair, only for a cluster. */
  @Column({ type: 'varchar', nullable: true })
  host: string | null;

  @Column({ type: 'int', default: 22 })
  port: number;

  @Column({ name: 'ssh_user', type: 'varchar', nullable: true })
  sshUser: string | null;

  /** Encrypted with SecretBox. Never returned by the API. */
  @Column({ name: 'private_key', type: 'text', nullable: true })
  privateKey: string | null;

  @Column({ name: 'public_key', type: 'varchar', nullable: true })
  publicKey: string | null;

  /** The trusted host key, once the user confirmed its fingerprint. */
  @Column({ name: 'host_key', type: 'text', nullable: true })
  hostKey: string | null;

  /** Offered by the server at the last scan, not yet trusted. */
  @Column({ name: 'scanned_host_key', type: 'text', nullable: true })
  scannedHostKey: string | null;

  @Column({ type: 'varchar', length: 16, default: 'new' })
  status: ServerStatus;

  /** The machine Zillsh runs on, added from its ThisServerKey. */
  @Column({ name: 'this_server', default: false })
  thisServer: boolean;

  /** What server_bootstrap reported, as the playbook wrote it; for a cluster, what its check found. */
  @Column({ type: 'jsonb', nullable: true })
  facts: Record<string, unknown> | null;

  /**
   * The provider Zillsh created it at (M23), through the team's integration
   * of that kind; null for a server added by its address.
   */
  @Column({ type: 'varchar', length: 16, nullable: true })
  provider: ProviderKind | null;

  /** The provider's id for the machine, recorded as soon as its create call answered. */
  @Column({ name: 'provider_id', type: 'text', nullable: true })
  providerId: string | null;

  /** The provider's id for the server's firewall, recorded as soon as its create call answered. */
  @Column({ name: 'provider_firewall_id', type: 'text', nullable: true })
  providerFirewallId: string | null;

  /** The provider's region, such as `fsn1` or `fra1`. */
  @Column({ type: 'text', nullable: true })
  region: string | null;

  /** The provider's size, such as `cpx22` or `s-2vcpu-4gb`. */
  @Column({ type: 'text', nullable: true })
  size: string | null;

  /**
   * The private half of the host key Zillsh made for a created server,
   * encrypted with SecretBox, until the machine is created with it: then
   * null. Never returned by the API.
   */
  @Column({ name: 'host_private_key', type: 'text', nullable: true })
  hostPrivateKey: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}

/**
 * Access to the machine Zillsh runs on, prepared by the installer with
 * `node dist/cli.js this-server-key`: a single row. A team that adds this
 * server gets a Server with a copy of it.
 */
@Entity('this_server_key')
@Check('"id" = 1')
export class ThisServerKey {
  @PrimaryColumn({ type: 'smallint', default: 1 })
  id: number;

  @Column({ name: 'ssh_user' })
  sshUser: string;

  @Column({ type: 'int', default: 22 })
  port: number;

  /** Encrypted with SecretBox. Never returned by the API. */
  @Column({ name: 'private_key', type: 'text' })
  privateKey: string;

  @Column({ name: 'public_key' })
  publicKey: string;

  /** This machine's own host key, which the installer read as root: trusted. */
  @Column({ name: 'host_key', type: 'text' })
  hostKey: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}

/** One playbook execution against a server. */
@Entity('runs')
@Index(['serverId', 'createdAt'])
export class Run {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'server_id' })
  serverId: string;

  @ManyToOne(() => Server, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'server_id' })
  server: Relation<Server>;

  @Column()
  playbook: string;

  @Column({ type: 'varchar', length: 16, default: 'queued' })
  status: RunStatus;

  @Column({ type: 'text', default: '' })
  log: string;

  @Column({ type: 'jsonb', nullable: true })
  result: Record<string, unknown> | null;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by' })
  creator: Relation<User> | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column({ name: 'started_at', type: 'timestamptz', nullable: true })
  startedAt: Date | null;

  @Column({ name: 'finished_at', type: 'timestamptz', nullable: true })
  finishedAt: Date | null;
}
