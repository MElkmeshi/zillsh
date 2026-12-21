import type { Repository } from '../instances/entities.js';
import type { BackupRepository } from './entities.js';
import { planRepositories, recordedRepositories } from './record.js';

const sha = (c: string) => c.repeat(40);
const attached = (
  id: string,
  url: string,
  fields: Partial<Repository> = {},
): Repository =>
  ({
    id,
    url,
    kind: 'addons',
    branch: 'main',
    deployedCommit: null,
    deployPublicKey: `ssh-ed25519 ${id}`,
    deployPrivateKey: `v1.${id}`,
    ...fields,
  }) as Repository;
const recorded = (
  id: string,
  url: string,
  fields: Partial<BackupRepository> = {},
): BackupRepository => ({
  id,
  name: url.replace(/^.*[:/]([^/]+\/[^/]+?)(\.git)?$/, '$1'),
  url,
  kind: 'addons',
  branch: 'main',
  commit: sha('a'),
  ...fields,
});

describe("a backup's record of its repositories", () => {
  it("keeps the last update's order, branches and commits, with each repository's URL and kind", () => {
    const one = attached('repo0001', 'git@github.com:acme/one.git', {
      branch: 'develop', // changed since the update: the update's branch counts
    });
    const ent = attached('repo0002', 'git@github.com:odoo/enterprise.git', {
      kind: 'enterprise',
      branch: '17.0',
    });
    expect(
      recordedRepositories(
        [
          {
            id: 'repo0001',
            name: 'acme/one',
            branch: 'main',
            commit: sha('b'),
            commitMessage: 'x',
          },
          {
            id: 'repo0002',
            name: 'odoo/enterprise',
            branch: '17.0',
            commit: sha('c'),
            commitMessage: null,
          },
        ],
        [ent, one],
      ),
    ).toEqual([
      {
        id: 'repo0001',
        name: 'acme/one',
        url: 'git@github.com:acme/one.git',
        kind: 'addons',
        branch: 'main',
        commit: sha('b'),
      },
      {
        id: 'repo0002',
        name: 'odoo/enterprise',
        url: 'git@github.com:odoo/enterprise.git',
        kind: 'enterprise',
        branch: '17.0',
        commit: sha('c'),
      },
    ]);
  });

  it('leaves out a repository detached since, and falls back to the deployed commit', () => {
    expect(
      recordedRepositories(
        [
          {
            id: 'gone0001',
            name: 'acme/gone',
            branch: 'main',
            commit: sha('d'),
            commitMessage: null,
          },
          {
            id: 'repo0001',
            name: 'acme/one',
            branch: 'main',
            commit: '',
            commitMessage: null,
          },
        ],
        [
          attached('repo0001', 'https://github.com/acme/one.git', {
            deployedCommit: sha('e'),
          }),
        ],
      ),
    ).toEqual([expect.objectContaining({ id: 'repo0001', commit: sha('e') })]);
    expect(recordedRepositories([], [attached('x', 'y')])).toEqual([]);
  });
});

describe('a new instance from a backup takes its repositories', () => {
  it('from the recorded repository, else from another of the team with its URL', () => {
    const still = attached('repo0001', 'git@github.com:acme/one.git');
    const elsewhere = attached('repo0009', 'git@github.com:acme/two.git');
    const [one, two] = planRepositories(
      [
        recorded('repo0001', 'git@github.com:acme/one.git'),
        recorded('repo0002', 'git@github.com:acme/two.git'),
      ],
      [elsewhere, still],
    );
    expect(one).toMatchObject({ source: still, missing: false });
    expect(two).toMatchObject({ source: elsewhere, missing: false });
  });

  it('marks an SSH repository no one holds missing, never an HTTPS one', () => {
    expect(
      planRepositories(
        [
          recorded('repo0001', 'git@github.com:acme/gone.git'),
          recorded('repo0002', 'https://github.com/acme/public.git'),
        ],
        [],
      ).map(({ source, missing }) => ({ source, missing })),
    ).toEqual([
      { source: null, missing: true },
      { source: null, missing: false },
    ]);
  });
});
