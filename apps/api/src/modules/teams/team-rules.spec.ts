import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateTeamDto } from './dto.js';
import { checkTls, newTeam } from './team-rules.js';

/** The fields POST /teams refuses, as the app's ValidationPipe checks them. */
const refused = async (body: object) =>
  (
    await validate(plainToInstance(CreateTeamDto, body), {
      whitelist: true,
      forbidNonWhitelisted: true,
    })
  ).map((error) => error.property);

describe('a new team', () => {
  it("starts with its domain and Let's Encrypt when given", async () => {
    const body = {
      name: ' Acme ',
      baseDomain: 'odoo.acme.com',
      tls: 'letsencrypt' as const,
      tlsEmail: 'ops@acme.com',
    };
    expect(await refused(body)).toEqual([]);
    expect(newTeam(body)).toEqual({
      name: 'Acme',
      baseDomain: 'odoo.acme.com',
      tls: 'letsencrypt',
      tlsEmail: 'ops@acme.com',
    });
  });

  it('needs only a name, as before', async () => {
    expect(await refused({ name: 'Ops' })).toEqual([]);
    expect(newTeam({ name: 'Ops' })).toEqual({
      name: 'Ops',
      baseDomain: null,
      tls: 'none',
      tlsEmail: null,
    });
    expect(await refused({})).toEqual(['name']);
  });

  it("is refused with Let's Encrypt but no email, before anything is saved", () => {
    expect(() => newTeam({ name: 'Acme', tls: 'letsencrypt' })).toThrow(
      BadRequestException,
    );
    expect(() =>
      newTeam({ name: 'Acme', baseDomain: 'acme.com', tls: 'letsencrypt' }),
    ).toThrow("tlsEmail is required for Let's Encrypt certificates");
  });

  it('checks its fields as Settings does', async () => {
    expect(await refused({ name: 'Acme', baseDomain: 'Not a domain' })).toEqual(
      ['baseDomain'],
    );
    expect(await refused({ name: 'Acme', baseDomain: 'acme' })).toEqual([
      'baseDomain',
    ]);
    expect(await refused({ name: 'Acme', tls: 'selfsigned' })).toEqual(['tls']);
    expect(await refused({ name: 'Acme', tlsEmail: 'not-an-email' })).toEqual([
      'tlsEmail',
    ]);
    expect(await refused({ name: 'x'.repeat(65) })).toEqual(['name']);
    expect(await refused({ name: 'Acme', owner: 'someone' })).toEqual([
      'owner',
    ]);
  });
});

describe('certificates', () => {
  it("need an email only with Let's Encrypt", () => {
    expect(() => checkTls({ tls: 'none', tlsEmail: null })).not.toThrow();
    expect(() =>
      checkTls({ tls: 'letsencrypt', tlsEmail: 'ops@acme.com' }),
    ).not.toThrow();
    expect(() => checkTls({ tls: 'letsencrypt', tlsEmail: null })).toThrow(
      BadRequestException,
    );
  });
});
