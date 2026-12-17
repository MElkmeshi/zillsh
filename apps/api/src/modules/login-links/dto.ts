import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length } from 'class-validator';
import { USERS_MAX } from './odoo-users.js';
import { LOGIN_REFUSALS, type LoginRefusalCode } from './rules.js';

export class LoginLinksStateDto {
  @ApiProperty({
    description:
      'Whether a login link can be made now. Whatever the role: only owners and admins may make one',
  })
  available: boolean;

  @ApiProperty({
    enum: LOGIN_REFUSALS,
    nullable: true,
    description:
      "Why not, as POST …/login-links answers 409; null when available. removing, no_database, stopped (start it first), busy (Odoo is down or restarting for a running update, restore, settings change, restart, Stop or Start), not_ready (odoo.conf hasn't the login lines yet: after the instance's next deploy or restart)",
  })
  code: LoginRefusalCode | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: "Available after the instance's next deploy or restart",
    description: 'The sentence to show; null when available',
  })
  reason: string | null;
}

export class OdooUserDto {
  @ApiProperty({
    example: 'admin',
    description:
      'Exactly as the database holds it: any text, to show as text and send back as it is',
  })
  login: string;

  @ApiProperty({ example: 'Mitchell Admin', description: "The partner's name" })
  name: string;

  @ApiProperty({
    enum: ['internal', 'portal'],
    description:
      'internal: an Odoo user (base.group_user). portal: any other active user that is not public, portal users in practice',
  })
  kind: 'internal' | 'portal';
}

export class OdooUsersDto {
  @ApiProperty({
    type: [OdooUserDto],
    description:
      "The database's active users, without the public and system users: admin first (else the user created as admin), then by name. The first is the default",
  })
  users: OdooUserDto[];

  @ApiProperty({
    description: `True when the database has more than ${USERS_MAX} such users: the first ${USERS_MAX} are listed, admin and internal users before portal ones`,
  })
  truncated: boolean;
}

export class NewLoginLinkDto {
  @ApiProperty({
    minLength: 1,
    maxLength: 512,
    description: 'One of the logins GET …/odoo-users lists, exactly',
  })
  @IsString()
  @Length(1, 512)
  login: string;
}

export class LoginLinkDto {
  @ApiProperty({
    example:
      'https://shop.acme.test/zillsh/login?token=eyJpIjoiazN4OW0ycGEiLCJk….H8awSuYk…',
    description:
      "Open it in a new tab at once: it logs in once, within 60 seconds. On the instance's main domain, https once its certificate is issued. A secret until used: never log it or keep it",
  })
  url: string;

  @ApiProperty({ format: 'date-time' })
  expiresAt: Date;
}
