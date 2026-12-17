import { Injectable } from '@nestjs/common';
import { createPrivateKey } from 'node:crypto';
import { DataSource } from 'typeorm';
import { SecretBox } from '../secrets/secret-box.js';
import { type LoginClaims, loginToken, newLoginKey } from './token.js';

interface StoredKey {
  public_key: string;
  /** Encrypted with SecretBox. */
  private_key: string;
}

const SELECT = 'SELECT public_key, private_key FROM login_key WHERE id = 1';

/**
 * Zillsh's one Ed25519 key for login links (decision 0012, M22), made on
 * first need. Its private key stays encrypted in the database and is
 * decrypted in memory only to sign; servers get the public key. The engine
 * passes it to every deploy and configure, the api signs links with it.
 */
@Injectable()
export class LoginKeys {
  constructor(
    private readonly dataSource: DataSource,
    private readonly secrets: SecretBox,
  ) {}

  /** The public key, base64 of its raw 32 bytes: zill_login_public_key. */
  async publicKey(): Promise<string> {
    return (await this.stored()).public_key;
  }

  /** A signed token for these claims. */
  async token(claims: LoginClaims): Promise<string> {
    const { private_key } = await this.stored();
    return loginToken(
      createPrivateKey(this.secrets.decrypt(private_key)),
      claims,
    );
  }

  /**
   * The key, made if there is none yet. When two processes or requests make
   * one at the same moment, the primary key keeps the first insert and the
   * other is dropped: both read the one that won.
   */
  private async stored(): Promise<StoredKey> {
    const [found] = (await this.dataSource.query(SELECT)) as StoredKey[];
    if (found) return found;
    const made = newLoginKey();
    await this.dataSource.query(
      `INSERT INTO login_key (id, public_key, private_key) VALUES (1, $1, $2)
       ON CONFLICT (id) DO NOTHING`,
      [made.publicKey, this.secrets.encrypt(made.privatePem)],
    );
    const [won] = (await this.dataSource.query(SELECT)) as StoredKey[];
    return won;
  }
}
