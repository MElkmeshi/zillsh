import { Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { contains, type Page, paging } from '../../common/pagination.js';
import { toBackup } from '../backups/backups.service.js';
import type { BackupDto } from '../backups/dto.js';
import { Backup } from '../backups/entities.js';
import type { RunStatus } from '../servers/entities.js';
import type {
  HistoryItemDto,
  HistoryKind,
  HistoryQuery,
  UpdateDto,
} from './dto.js';
import { Update } from './entities.js';
import { UpdatesService } from './updates.service.js';
import { toUpdateDto } from './views.js';

/**
 * An instance's updates, backups and restores, one row each, with what the
 * filters and `q` read: an update's repositories; a backup's storage name; a
 * restore's backup, its storage's and its instance's names. `backup_id` is
 * the backup itself, or the one a restore restored.
 */
const HISTORY = `
  SELECT 'update' AS kind, u.id, u.run_id, r.server_id, r.status, u.created_at,
         r.started_at, r.finished_at, u.created_by, NULL::uuid AS backup_id,
         u.repositories::text AS search
  FROM updates u JOIN runs r ON r.id = u.run_id
  WHERE u.instance_id = $1
  UNION ALL
  SELECT 'backup', b.id, b.run_id, r.server_id, b.status, b.created_at,
         r.started_at, r.finished_at, b.created_by, b.id, s.name
  FROM backups b JOIN backup_storages s ON s.id = b.storage_id
  LEFT JOIN runs r ON r.id = b.run_id
  WHERE b.instance_id = $1
  UNION ALL
  SELECT 'restore', x.id, x.run_id, r.server_id, r.status, x.created_at,
         r.started_at, r.finished_at, x.created_by, x.backup_id,
         concat_ws(' ', s.name, b.source_name)
  FROM restores x JOIN runs r ON r.id = x.run_id
  LEFT JOIN backups b ON b.id = x.backup_id
  LEFT JOIN backup_storages s ON s.id = b.storage_id
  WHERE x.instance_id = $1`;

/** $2 kind, $3 status, $4 the ILIKE pattern of `q`: each skipped when null. */
const FILTERS = `($2::text IS NULL OR h.kind = $2)
  AND ($3::text IS NULL OR h.status = $3)
  AND ($4::text IS NULL OR h.search ILIKE $4)`;

interface HistoryRow {
  kind: HistoryKind;
  id: string;
  run_id: string | null;
  server_id: string | null;
  status: RunStatus;
  created_at: Date;
  started_at: Date | null;
  finished_at: Date | null;
  backup_id: string | null;
  created_by: string | null;
  actor_name: string | null;
}

/**
 * The instance's History (T-121): filtered, counted, ordered and paged in
 * Postgres as one UNION ALL, so every page is right; then the page's
 * updates and backups are read to fill in their own fields.
 */
@Injectable()
export class HistoryService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly updates: UpdatesService,
  ) {}

  /** Newest first; 404 for another team's instance. */
  async list(
    teamId: string,
    instanceId: string,
    query: HistoryQuery,
  ): Promise<Page<HistoryItemDto>> {
    await this.updates.find(teamId, instanceId);
    const filters = [
      instanceId,
      query.kind ?? null,
      query.status ?? null,
      query.q ? contains(query.q) : null,
    ];
    const { take, skip } = paging(query);
    const rows = (await this.dataSource.query(
      `WITH h AS (${HISTORY})
       SELECT h.kind, h.id, h.run_id, h.server_id, h.status, h.created_at,
              h.started_at, h.finished_at, h.backup_id, h.created_by,
              a.name AS actor_name
       FROM h LEFT JOIN users a ON a.id = h.created_by
       WHERE ${FILTERS}
       ORDER BY h.created_at DESC, h.id DESC
       LIMIT $5 OFFSET $6`,
      [...filters, take, skip],
    )) as HistoryRow[];
    const [{ total }] = (await this.dataSource.query(
      `WITH h AS (${HISTORY}) SELECT count(*)::int AS total FROM h WHERE ${FILTERS}`,
      filters,
    )) as { total: number }[];

    const updates = await this.updatesOf(
      rows.filter((r) => r.kind === 'update').map((r) => r.id),
    );
    const backups = await this.backupsOf(
      rows.flatMap((r) => (r.backup_id ? [r.backup_id] : [])),
    );
    return {
      rows: rows.map((r) => ({
        kind: r.kind,
        id: r.id,
        runId: r.run_id,
        serverId: r.server_id,
        status: r.status,
        createdAt: r.created_at,
        startedAt: r.started_at,
        finishedAt: r.finished_at,
        actor:
          r.created_by && r.actor_name !== null
            ? { id: r.created_by, name: r.actor_name }
            : null,
        update: (r.kind === 'update' && updates.get(r.id)) || null,
        backup: (r.kind === 'backup' && backups.get(r.id)) || null,
        restoredBackup:
          (r.kind === 'restore' && r.backup_id && backups.get(r.backup_id)) ||
          null,
      })),
      total,
    };
  }

  private async updatesOf(ids: string[]): Promise<Map<string, UpdateDto>> {
    if (!ids.length) return new Map();
    const found = await this.dataSource.manager.find(Update, {
      where: { id: In(ids) },
      relations: { run: true },
    });
    return new Map(found.map((u) => [u.id, toUpdateDto(u, u.run)]));
  }

  private async backupsOf(ids: string[]): Promise<Map<string, BackupDto>> {
    if (!ids.length) return new Map();
    const found = await this.dataSource.manager.find(Backup, {
      where: { id: In(ids) },
      relations: { storage: true },
    });
    return new Map(found.map((b) => [b.id, toBackup(b)]));
  }
}
