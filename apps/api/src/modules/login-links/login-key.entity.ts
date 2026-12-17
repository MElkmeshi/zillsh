import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
} from 'typeorm';

/**
 * Zillsh's Ed25519 key for login links (decision 0012, M22): one per
 * install, a single row, made on first need (LoginKeys). Servers get only
 * the public key; the private key never leaves the control plane.
 */
@Entity('login_key')
@Check('"id" = 1')
export class LoginKey {
  @PrimaryColumn({ type: 'smallint', default: 1 })
  id: number;

  /** PKCS #8 PEM, encrypted with SecretBox. Never returned, logged or sent. */
  @Column({ name: 'private_key', type: 'text' })
  privateKey: string;

  /** Base64 of the raw 32 bytes, as servers get it in zill_login_public_key. */
  @Column({ name: 'public_key', type: 'varchar', length: 44 })
  publicKey: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
