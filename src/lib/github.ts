import {
  getDb,
  getSetting,
  getTodayDateString,
  markDailySyncedToday,
  needsDailySync,
  recordSyncLog,
  setSetting,
} from "@/lib/db";
import {
  generateChineseSummary,
  runWithConcurrency,
} from "@/lib/translate";
import type { SourceTag, SyncResult } from "@/types/project";

interface GitHubRepoItem {
  id: number;
  full_name: string;
  name: string;
  html_url: string;
  homepage?: string | null;
  description: string | null;
  language: string | null;
  topics?: string[];
  stargazers_count: number;
  forks_count: number;
  open_issues_count: number;
  created_at: string;
  pushed_at: string;
  owner: {
    login: string;
    avatar_url: string;
  };
}

interface GitHubSearchResponse {
  total_count: number;
  items: GitHubRepoItem[];
}

function formatIsoDateOffset(baseDate: Date, daysAgo: number): string {
  const target = new Date(baseDate.getTime() - daysAgo * 24 * 60 * 60 * 1000);
  return target.toISOString().slice(0, 10);
}

function computeVelocity(
  stars: number,
  createdAtIso: string,
  referenceNow: Date
): number {
  const createdMs = Date.parse(createdAtIso);
  if (Number.isNaN(createdMs)) return stars;
  const ageDays = Math.max(
    1,
    (referenceNow.getTime() - createdMs) / (1000 * 60 * 60 * 24)
  );
  return Number((stars / ageDays).toFixed(1));
}

function sanitizeHomepage(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function buildHeaders(): Record<string, string> {
  const token =
    getSetting("github_token")?.trim() || process.env.GITHUB_TOKEN?.trim();
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "github-radar-local-app",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function resolveGitHubNow(headers: Record<string, string>): Promise<Date> {
  try {
    const res = await fetch("https://api.github.com/rate_limit", {
      headers,
      cache: "no-store",
    });
    const dateHeader = res.headers.get("date");
    if (dateHeader) {
      const parsed = new Date(dateHeader);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed;
      }
    }
  } catch {
    // Fallback to local clock if rate_limit probe fails
  }
  return new Date();
}

async function searchGitHubRepos(
  query: string,
  perPage: number,
  headers: Record<string, string>
): Promise<{ items: GitHubRepoItem[]; rateLimitRemaining?: number }> {
  const url = new URL("https://api.github.com/search/repositories");
  url.searchParams.set("q", query);
  url.searchParams.set("sort", "stars");
  url.searchParams.set("order", "desc");
  url.searchParams.set("per_page", String(perPage));

  const res = await fetch(url.toString(), {
    headers,
    cache: "no-store",
  });

  const remainingHeader = res.headers.get("x-ratelimit-remaining");
  const rateLimitRemaining = remainingHeader
    ? Number(remainingHeader)
    : undefined;

  if (!res.ok) {
    const bodyText = await res.text();
    let msg = `GitHub API 错误 (${res.status})`;
    if (res.status === 403 || res.status === 429) {
      msg =
        "GitHub API 触发频率限制，请稍后再试，或在右上角「设置」中填入 GitHub Token 提高额度。";
    } else if (bodyText) {
      try {
        const parsed = JSON.parse(bodyText);
        if (parsed.message) msg = `GitHub API: ${parsed.message}`;
      } catch {
        // ignore JSON parse failure
      }
    }
    throw new Error(msg);
  }

  const data = (await res.json()) as GitHubSearchResponse;
  return {
    items: Array.isArray(data.items) ? data.items : [],
    rateLimitRemaining,
  };
}

let activeSyncPromise: Promise<SyncResult & { skipped?: boolean }> | null = null;

export async function syncTrendingProjects(options: {
  mode?: "daily" | "weekly" | "all" | "auto";
  language?: string;
  force?: boolean;
} = {}): Promise<SyncResult & { skipped?: boolean }> {
  const mode = options.mode || "all";

  if (mode === "auto" && !options.force && !needsDailySync()) {
    return {
      fetched: 0,
      inserted: 0,
      updated: 0,
      syncedAt: getSetting("last_sync_at") || new Date().toISOString(),
      mode: "all",
      skipped: true,
    };
  }

  if (activeSyncPromise) {
    return activeSyncPromise;
  }

  activeSyncPromise = runSyncInternal({
    mode: mode === "auto" ? "all" : mode,
    language: options.language,
  }).finally(() => {
    activeSyncPromise = null;
  });

  return activeSyncPromise;
}

async function runSyncInternal(options: {
  mode: "daily" | "weekly" | "all";
  language?: string;
}): Promise<SyncResult & { skipped?: boolean }> {
  const mode = options.mode;
  const langFilter =
    options.language && options.language !== "all"
      ? ` language:${options.language}`
      : "";

  const headers = buildHeaders();
  const syncedAt = new Date().toISOString();
  const discoveredDate = getTodayDateString();

  try {
    const githubNow = await resolveGitHubNow(headers);
    const collected = new Map<
      number,
      { repo: GitHubRepoItem; sourceTag: SourceTag }
    >();
    let lastRateLimitRemaining: number | undefined;

    if (mode === "daily" || mode === "all") {
      const sinceDaily = formatIsoDateOffset(githubNow, 7);
      const dailyQuery = `created:>${sinceDaily} stars:>20${langFilter}`;
      const res = await searchGitHubRepos(dailyQuery, 40, headers);
      lastRateLimitRemaining = res.rateLimitRemaining;
      for (const repo of res.items) {
        collected.set(repo.id, { repo, sourceTag: "daily" });
      }
    }

    if (mode === "weekly" || mode === "all") {
      const sinceWeekly = formatIsoDateOffset(githubNow, 30);
      const pushedRecent = formatIsoDateOffset(githubNow, 7);
      const weeklyQuery = `created:>${sinceWeekly} pushed:>${pushedRecent} stars:>100${langFilter}`;
      const res = await searchGitHubRepos(weeklyQuery, 40, headers);
      lastRateLimitRemaining = res.rateLimitRemaining ?? lastRateLimitRemaining;
      for (const repo of res.items) {
        if (!collected.has(repo.id)) {
          collected.set(repo.id, { repo, sourceTag: "weekly" });
        }
      }
    }

    // Build a comprehensive local GitHub catalog (~400+ repos, 20+ pages)
    // across major domains so local ExploreView is rich and instant.
    if (mode === "all" && !langFilter) {
      const catalogQueries = [
        { q: "stars:>30000", perPage: 100 },
        { q: "topic:ai stars:>3000", perPage: 80 },
        { q: "topic:ai-agent stars:>500", perPage: 60 },
        { q: "topic:frontend stars:>5000", perPage: 60 },
        { q: "topic:developer-tools stars:>2000", perPage: 60 },
        { q: "topic:self-hosted stars:>3000", perPage: 60 },
        { q: "topic:mcp stars:>200", perPage: 40 },
        { q: "language:Python stars:>15000", perPage: 50 },
      ];

      for (const cq of catalogQueries) {
        try {
          const res = await searchGitHubRepos(cq.q, cq.perPage, headers);
          lastRateLimitRemaining =
            res.rateLimitRemaining ?? lastRateLimitRemaining;
          for (const repo of res.items) {
            if (!collected.has(repo.id)) {
              collected.set(repo.id, { repo, sourceTag: "explore" });
            }
          }
        } catch {
          // If a secondary catalog query hits rate limit, keep already fetched repos
          break;
        }
      }
    }

    const db = getDb();
    let inserted = 0;
    let updated = 0;

    const findStmt = db.prepare(
      "SELECT id, initial_stars, stars, zh_summary FROM projects WHERE id = ?"
    );
    const insertStmt = db.prepare(`
      INSERT INTO projects (
        id, full_name, name, owner_login, owner_avatar, html_url, homepage,
        description, zh_summary, language, topics, stars, forks, open_issues,
        initial_stars, stars_delta, velocity_score, source_tag,
        repo_created_at, repo_pushed_at, discovered_date, discovered_at, last_synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const updateStmt = db.prepare(`
      UPDATE projects SET
        full_name = ?,
        name = ?,
        owner_login = ?,
        owner_avatar = ?,
        html_url = ?,
        homepage = ?,
        description = ?,
        zh_summary = COALESCE(NULLIF(?, ''), zh_summary),
        language = ?,
        topics = ?,
        stars = ?,
        forks = ?,
        open_issues = ?,
        stars_delta = ?,
        velocity_score = ?,
        repo_pushed_at = ?,
        last_synced_at = ?
      WHERE id = ?
    `);

    const entries = Array.from(collected.values());
    const existingMap = new Map<
      number,
      { id: number; initial_stars: number; stars: number; zh_summary: string | null }
    >();
    const needTranslation: GitHubRepoItem[] = [];

    for (const { repo } of entries) {
      const existing = findStmt.get(repo.id) as unknown as
        | { id: number; initial_stars: number; stars: number; zh_summary: string | null }
        | undefined;
      if (existing) {
        existingMap.set(repo.id, existing);
        if (!existing.zh_summary || !existing.zh_summary.trim()) {
          needTranslation.push(repo);
        }
      } else {
        needTranslation.push(repo);
      }
    }

    const translatedMap = new Map<number, string>();
    if (needTranslation.length > 0) {
      await runWithConcurrency(needTranslation, 8, async (repo) => {
        const zh = await generateChineseSummary({
          description: repo.description,
          language: repo.language,
          topics: (repo.topics || []).slice(0, 8),
        });
        translatedMap.set(repo.id, zh);
      });
    }

    for (const { repo, sourceTag } of entries) {
      const velocity = computeVelocity(
        repo.stargazers_count,
        repo.created_at,
        githubNow
      );
      const topicsJson = JSON.stringify((repo.topics || []).slice(0, 8));
      const homepage = sanitizeHomepage(repo.homepage);
      const existing = existingMap.get(repo.id);
      const zhSummary = translatedMap.get(repo.id) ?? existing?.zh_summary ?? null;

      if (!existing) {
        insertStmt.run(
          repo.id,
          repo.full_name,
          repo.name,
          repo.owner.login,
          repo.owner.avatar_url,
          repo.html_url,
          homepage,
          repo.description,
          zhSummary,
          repo.language,
          topicsJson,
          repo.stargazers_count,
          repo.forks_count,
          repo.open_issues_count,
          repo.stargazers_count,
          0,
          velocity,
          sourceTag,
          repo.created_at,
          repo.pushed_at,
          discoveredDate,
          syncedAt,
          syncedAt
        );
        inserted++;
      } else {
        const delta = Math.max(
          0,
          repo.stargazers_count - Number(existing.initial_stars)
        );
        updateStmt.run(
          repo.full_name,
          repo.name,
          repo.owner.login,
          repo.owner.avatar_url,
          repo.html_url,
          homepage,
          repo.description,
          zhSummary ?? "",
          repo.language,
          topicsJson,
          repo.stargazers_count,
          repo.forks_count,
          repo.open_issues_count,
          delta,
          velocity,
          repo.pushed_at,
          syncedAt,
          repo.id
        );
        updated++;
      }
    }

    setSetting("last_sync_at", syncedAt);
    if (mode === "all") {
      markDailySyncedToday();
    }
    recordSyncLog({
      syncedAt,
      mode,
      fetchedCount: collected.size,
      newCount: inserted,
      updatedCount: updated,
      status: "success",
      message: `抓取 ${collected.size} 个项目，新增 ${inserted} 个，更新 ${updated} 个`,
    });

    return {
      fetched: collected.size,
      inserted,
      updated,
      syncedAt,
      mode,
      rateLimitRemaining: lastRateLimitRemaining,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "同步 GitHub 数据失败";
    recordSyncLog({
      syncedAt,
      mode,
      fetchedCount: 0,
      newCount: 0,
      updatedCount: 0,
      status: "error",
      message,
    });
    throw error;
  }
}

export async function backfillChineseSummaries(): Promise<number> {
  const db = getDb();
  const rows = db
    .prepare(
      `
      SELECT id, description, language, topics
      FROM projects
      WHERE zh_summary IS NULL OR TRIM(zh_summary) = ''
      LIMIT 500
      `
    )
    .all() as unknown as {
    id: number;
    description: string | null;
    language: string | null;
    topics: string;
  }[];

  if (rows.length === 0) return 0;

  const updateStmt = db.prepare(
    "UPDATE projects SET zh_summary = ? WHERE id = ?"
  );

  await runWithConcurrency(rows, 5, async (row) => {
    let topics: string[] = [];
    try {
      const parsed = JSON.parse(row.topics);
      if (Array.isArray(parsed)) topics = parsed;
    } catch {
      topics = [];
    }
    const zh = await generateChineseSummary({
      description: row.description,
      language: row.language,
      topics,
    });
    updateStmt.run(zh, row.id);
  });

  return rows.length;
}

export interface ExploreOptions {
  query?: string;
  topic?: string;
  language?: string;
  minStars?: number;
  sort?: "stars" | "updated" | "forks" | "best-match";
  page?: number;
  perPage?: number;
}

export async function exploreGitHubRepos(options: ExploreOptions = {}) {
  const headers = buildHeaders();
  const page = Math.max(1, Math.min(50, options.page || 1));
  const perPage = Math.max(6, Math.min(20, options.perPage || 12));

  const queryParts: string[] = [];
  const trimmedQ = (options.query || "").trim();

  if (trimmedQ) {
    queryParts.push(trimmedQ);
  }

  if (options.topic && options.topic !== "all") {
    queryParts.push(`topic:${options.topic}`);
  }

  if (options.language && options.language !== "all") {
    queryParts.push(`language:${options.language}`);
  }

  if (options.minStars && options.minStars > 0) {
    queryParts.push(`stars:>=${options.minStars}`);
  } else if (!trimmedQ && (!options.topic || options.topic === "all")) {
    // Global GitHub overview default when no keyword/topic is specified
    queryParts.push("stars:>10000");
  }

  const finalQuery = queryParts.join(" ");
  const url = new URL("https://api.github.com/search/repositories");
  url.searchParams.set("q", finalQuery);
  if (options.sort && options.sort !== "best-match") {
    url.searchParams.set("sort", options.sort);
    url.searchParams.set("order", "desc");
  } else if (!trimmedQ) {
    url.searchParams.set("sort", "stars");
    url.searchParams.set("order", "desc");
  }
  url.searchParams.set("page", String(page));
  url.searchParams.set("per_page", String(perPage));

  const res = await fetch(url.toString(), {
    headers,
    cache: "no-store",
  });

  if (!res.ok) {
    if (res.status === 403 || res.status === 429) {
      throw new Error(
        "GitHub 全站搜索触发频率限制，请稍等几秒再试，或在右上角「设置」中填入 GitHub Token 提高额度。"
      );
    }
    throw new Error(`GitHub 搜索失败 (${res.status})`);
  }

  const data = (await res.json()) as GitHubSearchResponse;
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const totalCount = Math.min(Number(data.total_count || 0), 1000); // GitHub search API caps at 1000 results

  // Check which repos are already saved locally (and reuse cached zh_summary)
  const db = getDb();
  const savedMap = new Map<
    number,
    { is_starred: boolean; zh_summary: string | null }
  >();
  if (rawItems.length > 0) {
    const ids = rawItems.map((r) => r.id);
    const placeholders = ids.map(() => "?").join(", ");
    const rows = db
      .prepare(
        `SELECT id, is_starred, zh_summary FROM projects WHERE id IN (${placeholders})`
      )
      .all(...ids) as unknown as {
      id: number;
      is_starred: number;
      zh_summary: string | null;
    }[];
    for (const row of rows) {
      savedMap.set(Number(row.id), {
        is_starred: Boolean(row.is_starred),
        zh_summary: row.zh_summary || null,
      });
    }
  }

  const items = await runWithConcurrency(rawItems, 6, async (repo) => {
    const saved = savedMap.get(repo.id);
    const topics = (repo.topics || []).slice(0, 8);
    const zhSummary =
      saved?.zh_summary ||
      (await generateChineseSummary({
        description: repo.description,
        language: repo.language,
        topics,
      }));

    return {
      id: repo.id,
      full_name: repo.full_name,
      name: repo.name,
      owner_login: repo.owner.login,
      owner_avatar: repo.owner.avatar_url,
      html_url: repo.html_url,
      homepage: sanitizeHomepage(repo.homepage),
      description: repo.description,
      zh_summary: zhSummary,
      language: repo.language,
      topics,
      stars: repo.stargazers_count,
      forks: repo.forks_count,
      open_issues: repo.open_issues_count,
      repo_created_at: repo.created_at,
      repo_pushed_at: repo.pushed_at,
      is_saved: Boolean(saved),
      is_starred: Boolean(saved?.is_starred),
    };
  });

  return {
    items,
    totalCount,
    rawTotalCount: Number(data.total_count || 0),
    page,
    perPage,
    hasMore: page * perPage < totalCount,
  };
}
