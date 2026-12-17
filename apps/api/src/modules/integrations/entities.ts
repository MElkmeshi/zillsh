import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { Team } from '../teams/entities.js';

/** The services a team connects with a token (decision 0012): Cloudflare now; M23 adds Hetzner and DigitalOcean. */
export const INTEGRATION_KINDS = ['cloudflare'] as const;
export type IntegrationKind = (typeof INTEGRATION_KINDS)[number];

/**
 * A team's token for a service (T-104). One per team and kind. The token is
 * stored encrypted and never shown again; the engine decrypts it only for a
 * run that needs it.
 */
@Entity('team_integrations')
@Index(['teamId', 'kind'], { unique: true })
export class TeamIntegration {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'team_id' })
  teamId: string;

  @ManyToOne(() => Team, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'team_id' })
  team: Relation<Team>;

  @Column({ type: 'varchar', length: 16 })
  kind: IntegrationKind;

  /** Encrypted with SecretBox. */
  @Column({ type: 'text' })
  token: string;

  /** When the last test ran: at the token's addition, then at each Test. */
  @Column({ name: 'tested_at', type: 'timestamptz' })
  testedAt: Date;

  /** Why the last test failed, in Zillsh's words; null when it passed. */
  @Column({ name: 'test_error', type: 'text', nullable: true })
  testError: string | null;

  /** Cloudflare: the zones the last test found, lower-case and sorted; empty when it failed. */
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  zones: string[];

  /** When this token was added: a replaced token's own time. */
  @CreateDateColumn({ name: 'added_at', type: 'timestamptz' })
  addedAt: Date;
}
