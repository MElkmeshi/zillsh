// A team's domain and certificates, whether it is created with them (T-115)
// or changes them in Settings. Pure.
import { BadRequestException } from '@nestjs/common';
import type { CreateTeamDto } from './dto.js';
import type { Team } from './entities.js';

/** Let's Encrypt needs an account email. */
export function checkTls(team: Pick<Team, 'tls' | 'tlsEmail'>): void {
  if (team.tls === 'letsencrypt' && !team.tlsEmail)
    throw new BadRequestException(
      "tlsEmail is required for Let's Encrypt certificates",
    );
}

/** A new team's columns: its name, and its domain and certificates as given. */
export function newTeam(
  input: CreateTeamDto,
): Pick<Team, 'name' | 'baseDomain' | 'tls' | 'tlsEmail'> {
  const team = {
    name: input.name.trim(),
    baseDomain: input.baseDomain ?? null,
    tls: input.tls ?? 'none',
    tlsEmail: input.tlsEmail ?? null,
  };
  checkTls(team);
  return team;
}
