import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RIGHTS } from './rights.js';

// The Role the chart gives the API and what the engine asks for must be the
// same: a right missing from either shows only in someone's cluster.
it('is exactly the Role of the chart', () => {
  const chart = readFileSync(
    join(
      import.meta.dirname,
      '../../../../../infra/helm/zillsh/templates/instances.yaml',
    ),
    'utf8',
  );
  const list = (text: string) => text.split(',').map((item) => item.trim());
  const rules = [
    ...chart.matchAll(
      /- apiGroups: \[(.*)\]\n\s+resources: \[(.*)\]\n(?:\s+resourceNames: \[(.*)\]\n)?\s+verbs: \[(.*)\]/g,
    ),
  ];
  expect(rules).toHaveLength(chart.match(/- apiGroups:/g)!.length);
  const role = rules.flatMap(([, group, resources, names, verbs]) =>
    list(resources).map((resource) => ({
      group: group === '""' ? '' : group,
      resource,
      verbs: list(verbs),
      ...(names && {
        only: names.includes('postgresCluster') ? 'postgres' : 'namespace',
      }),
    })),
  );
  expect(role).toEqual(RIGHTS);
});
