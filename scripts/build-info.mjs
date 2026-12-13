// Writes an app's build-info.json, which its About page reads (T-096): Zillsh's
// version (the root package.json's), the commit (ZILL_COMMIT) and the build date,
// Zillsh's LICENSE, and every package the app ships in production, with its
// version and license, from `pnpm licenses list --prod`. Never a path.
//
//   node scripts/build-info.mjs <app> [<file>]   a build: the Dockerfiles', install.sh's
//   node scripts/build-info.mjs <app> --dev      next dev and nest start --watch
//
// <app> is apps/api or apps/web, where pnpm has installed its packages; <file>
// is <app>/build-info.json by default. In development there is no commit and no
// build date, and a failed package list leaves it empty instead of stopping.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const dev = args.includes('--dev');
const [app, file = app && join(app, 'build-info.json')] = args.filter((arg) => arg !== '--dev');
if (!app) {
  console.error('Usage: node scripts/build-info.mjs <app> [<file>] [--dev]');
  process.exit(2);
}

const root = new URL('../', import.meta.url);
const read = (name) => readFileSync(new URL(name, root), 'utf8');

let packages = [];
try {
  const output = execFileSync('pnpm', ['licenses', 'list', '--prod', '--json'], {
    cwd: app,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  // { "<license>": [{ name, versions, license, paths, … }] }: name, version and license only.
  packages = Object.values(JSON.parse(output))
    .flat()
    .flatMap(({ name, versions, license }) => versions.map((version) => ({ name, version, license })))
    .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version, 'en', { numeric: true }));
} catch (error) {
  if (!dev) throw error;
  console.warn(`build-info: no package list for ${app}: ${error.message}`);
}

const info = {
  version: JSON.parse(read('package.json')).version,
  commit: !dev && /^[0-9a-f]{7,40}$/.test(process.env.ZILL_COMMIT ?? '') ? process.env.ZILL_COMMIT : null,
  builtAt: dev ? null : new Date().toISOString(),
  license: read('LICENSE'),
  packages,
};
writeFileSync(file, `${JSON.stringify(info, null, 2)}\n`);
console.log(`build-info: ${file}, Zillsh ${info.version}, ${packages.length} packages`);
