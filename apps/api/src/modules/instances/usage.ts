// What an instance's card shows besides its own row: memory and CPU from the
// metrics the engine collects, its last backup, its edition and its first
// repository. Shared by the instances list, one instance and the team
// overview: one query for any number of instances.
import type { DataSource } from 'typeorm';
import type { CertificateState, Instance } from './entities.js';

/** Each instance's systemd MemoryMax, 2 GB (open decision 19). */
export const MEMORY_LIMIT = 2147483648;

export interface CpuReading {
  at: Date;
  cpuSeconds: number;
}

/**
 * CPU use in % of the server's CPUs over the readings given (the last 5
 * minutes): the CPU seconds the instance used, divided by the time elapsed
 * and the server's CPU count. A drop between two readings is a restart, whose
 * interval counts nothing. Null with fewer than two readings or no CPU count.
 */
export function cpuPercent(
  readings: CpuReading[],
  cpuCount: number | null,
): number | null {
  if (!cpuCount || cpuCount < 1 || readings.length < 2) return null;
  const sorted = [...readings].sort((a, b) => a.at.getTime() - b.at.getTime());
  const seconds = (sorted.at(-1)!.at.getTime() - sorted[0].at.getTime()) / 1000;
  if (seconds <= 0) return null;
  let used = 0;
  for (let i = 1; i < sorted.length; i++)
    used += Math.max(0, sorted[i].cpuSeconds - sorted[i - 1].cpuSeconds);
  const percent = (used / seconds / cpuCount) * 100;
  return Math.round(Math.min(percent, 100) * 10) / 10;
}

export interface Usage {
  memoryUsed: number | null;
  cpuPercent: number | null;
  /** The latest successful backup, and the name of the storage that holds it. */
  lastBackup: { at: Date; storage: string } | null;
  edition: 'community' | 'enterprise';
  firstRepository: { branch: string; deployedAt: Date | null } | null;
  /** The main domain's certificate: its URL is https once it is issued. */
  mainCertificate: CertificateState | null;
}

/** Usage by instance id. */
export async function instanceUsage(
  dataSource: DataSource,
  instances: Pick<Instance, 'id' | 'serverId'>[],
): Promise<Map<string, Usage>> {
  if (!instances.length) return new Map();
  const rows: {
    id: string;
    memory_used: string | null;
    cpu_count: number | null;
    cpu: { at: string; cpu: number }[] | null;
    last_backup: { at: string; storage: string } | null;
    enterprise: boolean;
    branch: string | null;
    deployed_at: Date | null;
    main_certificate: CertificateState | null;
  }[] = await dataSource.query(
    `SELECT i.id,
         (SELECT memory_used FROM metrics
          WHERE server_id = i.server_id AND instance_id = i.id AND at > now() - interval '5 minutes'
          ORDER BY at DESC LIMIT 1) AS memory_used,
         (SELECT cpu_count FROM metrics
          WHERE server_id = i.server_id AND instance_id IS NULL AND cpu_count IS NOT NULL
            AND at > now() - interval '5 minutes'
          ORDER BY at DESC LIMIT 1) AS cpu_count,
         (SELECT json_agg(json_build_object('at', at, 'cpu', cpu_seconds) ORDER BY at) FROM metrics
          WHERE server_id = i.server_id AND instance_id = i.id AND cpu_seconds IS NOT NULL
            AND at > now() - interval '5 minutes') AS cpu,
         (SELECT json_build_object('at', b.created_at, 'storage', s.name)
          FROM backups b JOIN backup_storages s ON s.id = b.storage_id
          WHERE b.instance_id = i.id AND b.status = 'success'
          ORDER BY b.created_at DESC LIMIT 1) AS last_backup,
         EXISTS (SELECT 1 FROM repositories
                 WHERE instance_id = i.id AND kind = 'enterprise') AS enterprise,
         (SELECT certificate FROM instance_domains
          WHERE instance_id = i.id AND main) AS main_certificate,
         r.branch, r.deployed_at
     FROM unnest($1::varchar[], $2::uuid[]) AS i (id, server_id)
     LEFT JOIN LATERAL (
       SELECT branch, deployed_at FROM repositories
       WHERE instance_id = i.id ORDER BY kind = 'enterprise', position LIMIT 1
     ) r ON true`,
    [instances.map((i) => i.id), instances.map((i) => i.serverId)],
  );
  return new Map(
    rows.map((r) => [
      r.id,
      {
        memoryUsed: r.memory_used === null ? null : Number(r.memory_used),
        cpuPercent: cpuPercent(
          (r.cpu ?? []).map((c) => ({ at: new Date(c.at), cpuSeconds: c.cpu })),
          r.cpu_count,
        ),
        lastBackup: r.last_backup && {
          at: new Date(r.last_backup.at),
          storage: r.last_backup.storage,
        },
        edition: r.enterprise ? 'enterprise' : 'community',
        firstRepository:
          r.branch === null
            ? null
            : { branch: r.branch, deployedAt: r.deployed_at },
        mainCertificate: r.main_certificate,
      },
    ]),
  );
}
