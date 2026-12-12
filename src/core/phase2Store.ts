import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { Phase2ScenarioType, SessionSummaryInfo } from './phase2Types';

export interface StoredSessionRow {
  sessionId: string;
  label: string;
  scenario: Phase2ScenarioType;
  createdAtIso: string;
  updatedAtIso: string;
  recordCount: number;
  alertCount: number;
  payloadJson: string;
}

export class Phase2DatabaseStore {
  private db: DatabaseSync;

  constructor(dbPath = process.env.WINDOWWISE_DB_PATH || './data/windowwise.db') {
    if (dbPath !== ':memory:') {
      const resolved = path.resolve(dbPath);
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
      this.db = new DatabaseSync(resolved);
    } else {
      this.db = new DatabaseSync(':memory:');
    }

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS phase2_sessions (
        session_id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        scenario TEXT NOT NULL,
        created_at_iso TEXT NOT NULL,
        updated_at_iso TEXT NOT NULL,
        record_count INTEGER NOT NULL DEFAULT 0,
        alert_count INTEGER NOT NULL DEFAULT 0,
        payload_json TEXT NOT NULL
      );
    `);
  }

  public saveSession(row: StoredSessionRow): void {
    const stmt = this.db.prepare(`
      INSERT INTO phase2_sessions (
        session_id,
        label,
        scenario,
        created_at_iso,
        updated_at_iso,
        record_count,
        alert_count,
        payload_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(session_id) DO UPDATE SET
        label = excluded.label,
        scenario = excluded.scenario,
        updated_at_iso = excluded.updated_at_iso,
        record_count = excluded.record_count,
        alert_count = excluded.alert_count,
        payload_json = excluded.payload_json
    `);

    stmt.run(
      row.sessionId,
      row.label,
      row.scenario,
      row.createdAtIso,
      row.updatedAtIso,
      row.recordCount,
      row.alertCount,
      row.payloadJson
    );
  }

  public loadAllSessions(): StoredSessionRow[] {
    const stmt = this.db.prepare(`
      SELECT
        session_id,
        label,
        scenario,
        created_at_iso,
        updated_at_iso,
        record_count,
        alert_count,
        payload_json
      FROM phase2_sessions
      ORDER BY updated_at_iso DESC
    `);
    const rows = stmt.all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      sessionId: String(r.session_id),
      label: String(r.label),
      scenario:
        r.scenario === 'AIR_QUALITY' || r.scenario === 'SMART_WASTE'
          ? r.scenario
          : 'FLOOD',
      createdAtIso: String(r.created_at_iso),
      updatedAtIso: String(r.updated_at_iso),
      recordCount: Number(r.record_count ?? 0),
      alertCount: Number(r.alert_count ?? 0),
      payloadJson: String(r.payload_json),
    }));
  }

  public listSessionSummaries(): SessionSummaryInfo[] {
    const stmt = this.db.prepare(`
      SELECT
        session_id,
        label,
        scenario,
        created_at_iso,
        updated_at_iso,
        record_count,
        alert_count
      FROM phase2_sessions
      ORDER BY updated_at_iso DESC
    `);
    const rows = stmt.all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      sessionId: String(r.session_id),
      label: String(r.label),
      scenario:
        r.scenario === 'AIR_QUALITY' || r.scenario === 'SMART_WASTE'
          ? r.scenario
          : 'FLOOD',
      createdAtIso: String(r.created_at_iso),
      updatedAtIso: String(r.updated_at_iso),
      recordCount: Number(r.record_count ?? 0),
      alertCount: Number(r.alert_count ?? 0),
    }));
  }

  public close(): void {
    this.db.close();
  }
}
