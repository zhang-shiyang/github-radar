import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  ProjectRecord,
  ProjectStats,
  SourceTag,
  SyncLogRecord,
} from "@/types/project";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "radar.db");

declare global {
  var __githubRadarDb: DatabaseSync | undefined;
}

function initSchema(db: DatabaseSync) {
  db.exec(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY,
      full_name TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      owner_login TEXT NOT NULL,
      owner_avatar TEXT NOT NULL,
      html_url TEXT NOT NULL,
      homepage TEXT,
      description TEXT,
      zh_summary TEXT,
      language TEXT,
      topics TEXT NOT NULL DEFAULT '[]',
      stars INTEGER NOT NULL DEFAULT 0,
      forks INTEGER NOT NULL DEFAULT 0,
      open_issues INTEGER NOT NULL DEFAULT 0,
      initial_stars INTEGER NOT NULL DEFAULT 0,
      stars_delta INTEGER NOT NULL DEFAULT 0,
      velocity_score REAL NOT NULL DEFAULT 0,
      source_tag TEXT NOT NULL DEFAULT 'daily',
      repo_created_at TEXT NOT NULL,
      repo_pushed_at TEXT NOT NULL,
      discovered_date TEXT NOT NULL,
      discovered_at TEXT NOT NULL,
      last_synced_at TEXT NOT NULL,
      is_starred INTEGER NOT NULL DEFAULT 0,
      is_read INTEGER NOT NULL DEFAULT 0,
      is_ignored INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_projects_discovered_date ON projects(discovered_date DESC);
    CREATE INDEX IF NOT EXISTS idx_projects_stars ON projects(stars DESC);
    CREATE INDEX IF NOT EXISTS idx_projects_velocity ON projects(velocity_score DESC);
    CREATE INDEX IF NOT EXISTS idx_projects_language ON projects(language);

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      synced_at TEXT NOT NULL,
      mode TEXT NOT NULL,
      fetched_count INTEGER NOT NULL DEFAULT 0,
      new_count INTEGER NOT NULL DEFAULT 0,
      updated_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'success',
      message TEXT
    );
  `);

  // Safe migrations for existing databases
  const cols = db.prepare("PRAGMA table_info(projects)").all() as unknown as {
    name: string;
  }[];
  const colNames = new Set(cols.map((c) => c.name));
  if (!colNames.has("zh_summary")) {
    db.exec("ALTER TABLE projects ADD COLUMN zh_summary TEXT");
  }
  if (!colNames.has("homepage")) {
    db.exec("ALTER TABLE projects ADD COLUMN homepage TEXT");
  }
}

export function getDb(): DatabaseSync {
  if (!globalThis.__githubRadarDb) {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const db = new DatabaseSync(DB_PATH);
    initSchema(db);
    globalThis.__githubRadarDb = db;
  }
  return globalThis.__githubRadarDb;
}

interface RawProjectRow {
  id: number;
  full_name: string;
  name: string;
  owner_login: string;
  owner_avatar: string;
  html_url: string;
  homepage: string | null;
  description: string | null;
  zh_summary: string | null;
  language: string | null;
  topics: string;
  stars: number;
  forks: number;
  open_issues: number;
  initial_stars: number;
  stars_delta: number;
  velocity_score: number;
  source_tag: string;
  repo_created_at: string;
  repo_pushed_at: string;
  discovered_date: string;
  discovered_at: string;
  last_synced_at: string;
  is_starred: number;
  is_read: number;
  is_ignored: number;
  note: string;
}

function mapRow(row: RawProjectRow): ProjectRecord {
  let topics: string[] = [];
  try {
    const parsed = JSON.parse(row.topics);
    if (Array.isArray(parsed)) {
      topics = parsed.filter((t): t is string => typeof t === "string");
    }
  } catch {
    topics = [];
  }

  return {
    id: Number(row.id),
    full_name: row.full_name,
    name: row.name,
    owner_login: row.owner_login,
    owner_avatar: row.owner_avatar,
    html_url: row.html_url,
    homepage: row.homepage || null,
    description: row.description,
    zh_summary: row.zh_summary || null,
    language: row.language,
    topics,
    stars: Number(row.stars),
    forks: Number(row.forks),
    open_issues: Number(row.open_issues),
    initial_stars: Number(row.initial_stars),
    stars_delta: Number(row.stars_delta),
    velocity_score: Number(row.velocity_score),
    source_tag: (row.source_tag === "weekly"
      ? "weekly"
      : row.source_tag === "explore"
        ? "explore"
        : "daily") as SourceTag,
    repo_created_at: row.repo_created_at,
    repo_pushed_at: row.repo_pushed_at,
    discovered_date: row.discovered_date,
    discovered_at: row.discovered_at,
    last_synced_at: row.last_synced_at,
    is_starred: Boolean(row.is_starred),
    is_read: Boolean(row.is_read),
    is_ignored: Boolean(row.is_ignored),
    note: row.note || "",
  };
}

export function getTodayDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function needsDailySync(): boolean {
  const lastDate = getSetting("last_auto_sync_date");
  return lastDate !== getTodayDateString();
}

export function markDailySyncedToday(): void {
  setSetting("last_auto_sync_date", getTodayDateString());
}

export interface ProjectQueryOptions {
  tab?: "all" | "unread" | "starred" | "ignored";
  search?: string;
  language?: string;
  source?: "all" | "daily" | "weekly";
  sort?: "digest" | "stars" | "velocity" | "newest";
}

export function listProjects(options: ProjectQueryOptions = {}): ProjectRecord[] {
  const db = getDb();
  const where: string[] = [];
  const params: (string | number)[] = [];

  const tab = options.tab || "all";
  if (tab === "ignored") {
    where.push("is_ignored = 1");
  } else {
    where.push("is_ignored = 0");
    if (tab === "unread") {
      where.push("is_read = 0");
    } else if (tab === "starred") {
      where.push("is_starred = 1");
    }
  }

  if (options.language && options.language !== "all") {
    where.push("language = ?");
    params.push(options.language);
  }

  if (options.source && options.source !== "all") {
    where.push("source_tag = ?");
    params.push(options.source);
  }

  if (options.search && options.search.trim()) {
    const q = `%${options.search.trim().toLowerCase()}%`;
    where.push(
      "(LOWER(full_name) LIKE ? OR LOWER(COALESCE(description, '')) LIKE ? OR LOWER(COALESCE(zh_summary, '')) LIKE ? OR LOWER(topics) LIKE ? OR LOWER(note) LIKE ?)"
    );
    params.push(q, q, q, q, q);
  }

  let orderBy = "discovered_date DESC, velocity_score DESC, stars DESC";
  if (options.sort === "stars") {
    orderBy = "stars DESC, velocity_score DESC";
  } else if (options.sort === "velocity") {
    orderBy = "velocity_score DESC, stars DESC";
  } else if (options.sort === "newest") {
    orderBy = "repo_created_at DESC, stars DESC";
  }

  const sql = `
    SELECT * FROM projects
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
    ORDER BY ${orderBy}
    LIMIT 300
  `;

  const stmt = db.prepare(sql);
  const rows = stmt.all(...params) as unknown as RawProjectRow[];
  return rows.map(mapRow);
}

export function getProjectStats(): ProjectStats {
  const db = getDb();
  const today = getTodayDateString();

  const counts = db
    .prepare(
      `
      SELECT
        SUM(CASE WHEN is_ignored = 0 THEN 1 ELSE 0 END) AS total,
        SUM(CASE WHEN is_ignored = 0 AND is_read = 0 THEN 1 ELSE 0 END) AS unread,
        SUM(CASE WHEN is_ignored = 0 AND is_starred = 1 THEN 1 ELSE 0 END) AS starred,
        SUM(CASE WHEN is_ignored = 1 THEN 1 ELSE 0 END) AS ignored,
        SUM(CASE WHEN is_ignored = 0 AND discovered_date = ? THEN 1 ELSE 0 END) AS todayCount
      FROM projects
      `
    )
    .get(today) as unknown as {
    total: number | null;
    unread: number | null;
    starred: number | null;
    ignored: number | null;
    todayCount: number | null;
  };

  const langRows = db
    .prepare(
      `
      SELECT language AS name, COUNT(*) AS count
      FROM projects
      WHERE is_ignored = 0 AND language IS NOT NULL AND language != ''
      GROUP BY language
      ORDER BY count DESC, name ASC
      LIMIT 20
      `
    )
    .all() as unknown as { name: string; count: number }[];

  return {
    total: Number(counts?.total || 0),
    unread: Number(counts?.unread || 0),
    starred: Number(counts?.starred || 0),
    ignored: Number(counts?.ignored || 0),
    todayCount: Number(counts?.todayCount || 0),
    languages: langRows.map((r) => ({
      name: r.name,
      count: Number(r.count),
    })),
  };
}

export function updateProjectState(
  id: number,
  updates: {
    is_starred?: boolean;
    is_read?: boolean;
    is_ignored?: boolean;
    note?: string;
  }
): ProjectRecord | null {
  const db = getDb();
  const fields: string[] = [];
  const params: (string | number)[] = [];

  if (typeof updates.is_starred === "boolean") {
    fields.push("is_starred = ?");
    params.push(updates.is_starred ? 1 : 0);
  }
  if (typeof updates.is_read === "boolean") {
    fields.push("is_read = ?");
    params.push(updates.is_read ? 1 : 0);
  }
  if (typeof updates.is_ignored === "boolean") {
    fields.push("is_ignored = ?");
    params.push(updates.is_ignored ? 1 : 0);
  }
  if (typeof updates.note === "string") {
    fields.push("note = ?");
    params.push(updates.note);
  }

  if (fields.length === 0) {
    const row = db
      .prepare("SELECT * FROM projects WHERE id = ?")
      .get(id) as unknown as RawProjectRow | undefined;
    return row ? mapRow(row) : null;
  }

  params.push(id);
  db.prepare(`UPDATE projects SET ${fields.join(", ")} WHERE id = ?`).run(
    ...params
  );

  const row = db
    .prepare("SELECT * FROM projects WHERE id = ?")
    .get(id) as unknown as RawProjectRow | undefined;
  return row ? mapRow(row) : null;
}

export function markDateAsRead(date: string): number {
  const db = getDb();
  const result = db
    .prepare(
      "UPDATE projects SET is_read = 1 WHERE discovered_date = ? AND is_ignored = 0 AND is_read = 0"
    )
    .run(date);
  return Number(result.changes || 0);
}

export interface LocalCatalogOptions {
  query?: string;
  topic?: string;
  language?: string;
  minStars?: number;
  sort?: "stars" | "updated" | "forks" | "newest";
  page?: number;
  perPage?: number;
}

const TOPIC_KEYWORDS: Record<string, string[]> = {
  ai: ["ai", "artificial-intelligence", "machine-learning", "deep-learning", "llm", "gpt", "人工智能", "大模型"],
  "ai-agent": ["agent", "agents", "ai-agent", "autonomous", "agentic", "代理", "智能体"],
  llm: ["llm", "gpt", "claude", "gemini", "ollama", "transformer", "rag", "大模型"],
  frontend: ["frontend", "react", "vue", "nextjs", "svelte", "tailwindcss", "css", "web", "ui", "前端"],
  "developer-tools": ["cli", "devtools", "developer-tools", "ide", "editor", "terminal", "productivity", "工具"],
  "self-hosted": ["self-hosted", "docker", "homelab", "server", "自托管"],
  mcp: ["mcp", "model-context-protocol"],
};

export function listLocalCatalog(options: LocalCatalogOptions = {}) {
  const db = getDb();
  const where: string[] = ["is_ignored = 0"];
  const params: (string | number)[] = [];

  if (options.language && options.language !== "all") {
    where.push("language = ?");
    params.push(options.language);
  }

  if (options.minStars && options.minStars > 0) {
    where.push("stars >= ?");
    params.push(options.minStars);
  }

  if (options.topic && options.topic !== "all") {
    const keywords = TOPIC_KEYWORDS[options.topic] || [options.topic];
    const topicClauses = keywords.map(
      () =>
        "(LOWER(topics) LIKE ? OR LOWER(COALESCE(description, '')) LIKE ? OR LOWER(COALESCE(zh_summary, '')) LIKE ? OR LOWER(full_name) LIKE ?)"
    );
    where.push(`(${topicClauses.join(" OR ")})`);
    for (const kw of keywords) {
      const like = `%${kw.toLowerCase()}%`;
      params.push(like, like, like, like);
    }
  }

  if (options.query && options.query.trim()) {
    const tokens = options.query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 5);
    for (const token of tokens) {
      const like = `%${token}%`;
      where.push(
        "(LOWER(full_name) LIKE ? OR LOWER(COALESCE(zh_summary, '')) LIKE ? OR LOWER(COALESCE(description, '')) LIKE ? OR LOWER(topics) LIKE ? OR LOWER(COALESCE(language, '')) LIKE ? OR LOWER(note) LIKE ?)"
      );
      params.push(like, like, like, like, like, like);
    }
  }

  let orderBy = "stars DESC, velocity_score DESC";
  if (options.sort === "updated") {
    orderBy = "repo_pushed_at DESC, stars DESC";
  } else if (options.sort === "forks") {
    orderBy = "forks DESC, stars DESC";
  } else if (options.sort === "newest") {
    orderBy = "repo_created_at DESC, stars DESC";
  }

  const page = Math.max(1, options.page || 1);
  const perPage = Math.max(6, Math.min(40, options.perPage || 20));
  const offset = (page - 1) * perPage;

  const whereSql = `WHERE ${where.join(" AND ")}`;

  const countRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM projects ${whereSql}`)
    .get(...params) as unknown as { cnt: number };
  const totalCount = Number(countRow?.cnt || 0);

  const totalCatalogRow = db
    .prepare("SELECT COUNT(*) AS cnt FROM projects WHERE is_ignored = 0")
    .get() as unknown as { cnt: number };
  const totalCatalogCount = Number(totalCatalogRow?.cnt || 0);

  const rows = db
    .prepare(
      `SELECT * FROM projects ${whereSql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`
    )
    .all(...params, perPage, offset) as unknown as RawProjectRow[];

  const langRows = db
    .prepare(
      `
      SELECT language AS name, COUNT(*) AS count
      FROM projects
      WHERE is_ignored = 0 AND language IS NOT NULL AND language != ''
      GROUP BY language
      ORDER BY count DESC, name ASC
      LIMIT 25
      `
    )
    .all() as unknown as { name: string; count: number }[];

  return {
    items: rows.map(mapRow),
    totalCount,
    totalCatalogCount,
    page,
    perPage,
    hasMore: page * perPage < totalCount,
    languages: langRows.map((r) => ({ name: r.name, count: Number(r.count) })),
  };
}

export function getSavedRepoStateMap(
  ids: number[]
): Map<number, { is_starred: boolean }> {
  const result = new Map<number, { is_starred: boolean }>();
  if (ids.length === 0) return result;
  const db = getDb();
  const placeholders = ids.map(() => "?").join(", ");
  const rows = db
    .prepare(`SELECT id, is_starred FROM projects WHERE id IN (${placeholders})`)
    .all(...ids) as unknown as { id: number; is_starred: number }[];
  for (const row of rows) {
    result.set(Number(row.id), { is_starred: Boolean(row.is_starred) });
  }
  return result;
}

export function saveExploreRepoToRadar(
  repo: {
    id: number;
    full_name: string;
    name: string;
    owner_login: string;
    owner_avatar: string;
    html_url: string;
    homepage: string | null;
    description: string | null;
    zh_summary: string;
    language: string | null;
    topics: string[];
    stars: number;
    forks: number;
    open_issues: number;
    repo_created_at: string;
    repo_pushed_at: string;
  },
  options: { star?: boolean } = {}
): ProjectRecord {
  const db = getDb();
  const nowIso = new Date().toISOString();
  const today = getTodayDateString();
  const existing = db
    .prepare("SELECT id, initial_stars, is_starred FROM projects WHERE id = ?")
    .get(repo.id) as unknown as
    | { id: number; initial_stars: number; is_starred: number }
    | undefined;

  const createdMs = Date.parse(repo.repo_created_at);
  const ageDays = Number.isNaN(createdMs)
    ? 1
    : Math.max(1, (Date.now() - createdMs) / (1000 * 60 * 60 * 24));
  const velocity = Number((repo.stars / ageDays).toFixed(1));
  const topicsJson = JSON.stringify((repo.topics || []).slice(0, 8));

  if (!existing) {
    db.prepare(
      `
      INSERT INTO projects (
        id, full_name, name, owner_login, owner_avatar, html_url, homepage,
        description, zh_summary, language, topics, stars, forks, open_issues,
        initial_stars, stars_delta, velocity_score, source_tag,
        repo_created_at, repo_pushed_at, discovered_date, discovered_at, last_synced_at,
        is_starred, is_read, is_ignored
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'explore', ?, ?, ?, ?, ?, ?, 0, 0)
      `
    ).run(
      repo.id,
      repo.full_name,
      repo.name,
      repo.owner_login,
      repo.owner_avatar,
      repo.html_url,
      repo.homepage,
      repo.description,
      repo.zh_summary,
      repo.language,
      topicsJson,
      repo.stars,
      repo.forks,
      repo.open_issues,
      repo.stars,
      0,
      velocity,
      repo.repo_created_at,
      repo.repo_pushed_at,
      today,
      nowIso,
      nowIso,
      options.star ? 1 : 0
    );
  } else {
    const nextStarred = options.star ? 1 : existing.is_starred;
    const delta = Math.max(0, repo.stars - Number(existing.initial_stars));
    db.prepare(
      `
      UPDATE projects SET
        stars = ?,
        forks = ?,
        open_issues = ?,
        stars_delta = ?,
        zh_summary = COALESCE(NULLIF(?, ''), zh_summary),
        homepage = COALESCE(?, homepage),
        is_starred = ?,
        is_ignored = 0,
        last_synced_at = ?
      WHERE id = ?
      `
    ).run(
      repo.stars,
      repo.forks,
      repo.open_issues,
      delta,
      repo.zh_summary,
      repo.homepage,
      nextStarred,
      nowIso,
      repo.id
    );
  }

  const saved = db
    .prepare("SELECT * FROM projects WHERE id = ?")
    .get(repo.id) as unknown as RawProjectRow;
  return mapRow(saved);
}

export function deleteProject(id: number): boolean {
  const db = getDb();
  const result = db.prepare("DELETE FROM projects WHERE id = ?").run(id);
  return Number(result.changes || 0) > 0;
}

export function getSetting(key: string): string | null {
  const db = getDb();
  const row = db
    .prepare("SELECT value FROM settings WHERE key = ?")
    .get(key) as unknown as { value: string } | undefined;
  return row ? row.value : null;
}

export function setSetting(key: string, value: string): void {
  const db = getDb();
  db.prepare(
    `
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `
  ).run(key, value);
}

export function recordSyncLog(entry: {
  syncedAt: string;
  mode: string;
  fetchedCount: number;
  newCount: number;
  updatedCount: number;
  status: "success" | "error";
  message?: string;
}): void {
  const db = getDb();
  db.prepare(
    `
    INSERT INTO sync_logs (synced_at, mode, fetched_count, new_count, updated_count, status, message)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    `
  ).run(
    entry.syncedAt,
    entry.mode,
    entry.fetchedCount,
    entry.newCount,
    entry.updatedCount,
    entry.status,
    entry.message ?? null
  );
}

export function getRecentSyncLogs(limit = 10): SyncLogRecord[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM sync_logs ORDER BY id DESC LIMIT ?")
    .all(limit) as unknown as SyncLogRecord[];
  return rows.map((r) => ({
    ...r,
    id: Number(r.id),
    fetched_count: Number(r.fetched_count),
    new_count: Number(r.new_count),
    updated_count: Number(r.updated_count),
  }));
}
