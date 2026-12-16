export type SourceTag = "daily" | "weekly" | "explore";

export interface ExploreRepoItem {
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
  is_saved: boolean;
  is_starred: boolean;
}

export interface ProjectRecord {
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
  topics: string[];
  stars: number;
  forks: number;
  open_issues: number;
  initial_stars: number;
  stars_delta: number;
  velocity_score: number;
  source_tag: SourceTag;
  repo_created_at: string;
  repo_pushed_at: string;
  discovered_date: string;
  discovered_at: string;
  last_synced_at: string;
  is_starred: boolean;
  is_read: boolean;
  is_ignored: boolean;
  note: string;
}

export interface ProjectStats {
  total: number;
  unread: number;
  starred: number;
  ignored: number;
  todayCount: number;
  languages: { name: string; count: number }[];
}

export interface SyncResult {
  fetched: number;
  inserted: number;
  updated: number;
  syncedAt: string;
  mode: "daily" | "weekly" | "all";
  rateLimitRemaining?: number;
}

export interface SyncLogRecord {
  id: number;
  synced_at: string;
  mode: string;
  fetched_count: number;
  new_count: number;
  updated_count: number;
  status: string;
  message: string | null;
}
