"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bookmark,
  CalendarDays,
  CheckCheck,
  Compass,
  EyeOff,
  Globe2,
  Inbox,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import { ExploreView } from "@/components/ExploreView";
import { ProjectCard } from "@/components/ProjectCard";
import { SettingsModal } from "@/components/SettingsModal";
import { formatDigestDateLabel, formatRelativeTime } from "@/lib/format";
import type {
  ProjectRecord,
  ProjectStats,
  SyncResult,
} from "@/types/project";

type ViewMode = "radar" | "explore";
type TabType = "all" | "unread" | "starred" | "ignored";
type SortType = "digest" | "velocity" | "stars" | "newest";
type SourceFilter = "all" | "daily" | "weekly";

const EMPTY_STATS: ProjectStats = {
  total: 0,
  unread: 0,
  starred: 0,
  ignored: 0,
  todayCount: 0,
  languages: [],
};

export function RadarApp() {
  const [viewMode, setViewMode] = useState<ViewMode>("radar");
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [stats, setStats] = useState<ProjectStats>(EMPTY_STATS);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);

  const [tab, setTab] = useState<TabType>("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [language, setLanguage] = useState("all");
  const [source, setSource] = useState<SourceFilter>("all");
  const [sort, setSort] = useState<SortType>("digest");

  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [autoSyncing, setAutoSyncing] = useState(false);
  const [syncedToday, setSyncedToday] = useState(false);
  const [exploreRefreshKey, setExploreRefreshKey] = useState(0);
  const autoSyncTriggeredRef = useRef(false);
  const [toast, setToast] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const showToast = useCallback((type: "success" | "error", text: string) => {
    setToast({ type, text });
  }, []);

  // Debounce search query
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 220);
    return () => clearTimeout(timer);
  }, [search]);

  // Auto-dismiss toast
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  const fetchProjects = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        tab,
        sort,
        source,
        language,
      });
      if (debouncedSearch.trim()) {
        params.set("search", debouncedSearch.trim());
      }
      const res = await fetch(`/api/projects?${params.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error("获取列表失败");
      const data = (await res.json()) as {
        projects: ProjectRecord[];
        stats: ProjectStats;
        lastSyncAt: string | null;
        needsDailySync?: boolean;
      };
      setProjects(data.projects || []);
      setStats(data.stats || EMPTY_STATS);
      setLastSyncAt(data.lastSyncAt || null);
      setSyncedToday(data.needsDailySync === false);

      // Once per day on first open: silently sync in background without blocking local UI
      if (data.needsDailySync && !autoSyncTriggeredRef.current) {
        autoSyncTriggeredRef.current = true;
        setAutoSyncing(true);
        void (async () => {
          try {
            const syncRes = await fetch("/api/sync", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ mode: "auto" }),
            });
            const syncData = (await syncRes.json()) as {
              ok?: boolean;
              result?: SyncResult & { skipped?: boolean };
            };
            if (syncRes.ok && syncData.ok && syncData.result) {
              setSyncedToday(true);
              if (!syncData.result.skipped) {
                setToast({
                  type: "success",
                  text: `今日首次自动更新完成：新增 ${syncData.result.inserted} 个，更新 ${syncData.result.updated} 个（已保存到本地）`,
                });
                setExploreRefreshKey((k) => k + 1);
                await fetchProjects();
              }
            }
          } catch {
            // Silent background failure; user still has full local data
          } finally {
            setAutoSyncing(false);
          }
        })();
      }
    } catch {
      setToast({ type: "error", text: "读取本地项目列表失败，请刷新重试。" });
    } finally {
      setLoading(false);
    }
  }, [tab, sort, source, language, debouncedSearch]);

  useEffect(() => {
    void fetchProjects();
  }, [fetchProjects]);

  const handleSync = async (mode: "all" | "daily" | "weekly" = "all") => {
    setSyncing(true);
    try {
      const res = await fetch("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          language: language !== "all" ? language : undefined,
        }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        result?: SyncResult;
        error?: string;
      };

      if (!res.ok || !data.ok || !data.result) {
        throw new Error(data.error || "同步失败");
      }

      const r = data.result;
      setSyncedToday(true);
      setExploreRefreshKey((k) => k + 1);
      setToast({
        type: "success",
        text: `同步完成：抓取 ${r.fetched} 个项目，新增 ${r.inserted} 个，更新 ${r.updated} 个。`,
      });
      await fetchProjects();
    } catch (error) {
      setToast({
        type: "error",
        text: error instanceof Error ? error.message : "同步 GitHub 失败",
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleUpdateProject = async (
    id: number,
    updates: {
      is_starred?: boolean;
      is_read?: boolean;
      is_ignored?: boolean;
      note?: string;
    }
  ) => {
    // Optimistic update
    setProjects((prev) =>
      prev
        .map((p) => (p.id === id ? { ...p, ...updates } : p))
        .filter((p) => {
          if (tab === "ignored") return p.is_ignored;
          if (p.is_ignored) return false;
          if (tab === "unread") return !p.is_read;
          if (tab === "starred") return p.is_starred;
          return true;
        })
    );

    try {
      const res = await fetch(`/api/projects/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      });
      if (!res.ok) throw new Error("更新失败");
      // Refresh counts quietly
      const statsRes = await fetch(
        `/api/projects?tab=${tab}&sort=${sort}&source=${source}&language=${encodeURIComponent(
          language
        )}&search=${encodeURIComponent(debouncedSearch.trim())}`,
        { cache: "no-store" }
      );
      if (statsRes.ok) {
        const data = (await statsRes.json()) as {
          projects: ProjectRecord[];
          stats: ProjectStats;
          lastSyncAt: string | null;
        };
        setProjects(data.projects || []);
        setStats(data.stats || EMPTY_STATS);
      }
    } catch {
      setToast({ type: "error", text: "更新状态失败，请重试。" });
      await fetchProjects();
    }
  };

  const handleMarkDateRead = async (date: string) => {
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "mark_date_read", date }),
      });
      if (res.ok) {
        setToast({
          type: "success",
          text: `已将 ${date} 的项目全部标记为已读`,
        });
        await fetchProjects();
      }
    } catch {
      setToast({ type: "error", text: "批量标记已读失败" });
    }
  };

  // Group projects by discovered_date when using daily digest sort
  const groupedByDate = useMemo(() => {
    if (sort !== "digest") return null;
    const groups = new Map<string, ProjectRecord[]>();
    for (const project of projects) {
      const key = project.discovered_date;
      const arr = groups.get(key) || [];
      arr.push(project);
      groups.set(key, arr);
    }
    return Array.from(groups.entries());
  }, [projects, sort]);

  const tabs: {
    id: TabType;
    label: string;
    count: number;
    icon: React.ReactNode;
  }[] = [
    {
      id: "all",
      label: "全部发现",
      count: stats.total,
      icon: <Compass className="h-4 w-4" />,
    },
    {
      id: "unread",
      label: "未读",
      count: stats.unread,
      icon: <Inbox className="h-4 w-4" />,
    },
    {
      id: "starred",
      label: "已收藏",
      count: stats.starred,
      icon: <Bookmark className="h-4 w-4" />,
    },
    {
      id: "ignored",
      label: "已忽略",
      count: stats.ignored,
      icon: <EyeOff className="h-4 w-4" />,
    },
  ];

  return (
    <div className="min-h-screen bg-[#f7f9fc] text-slate-900">
      {/* Top Sticky Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-cyan-500 text-white shadow-sm shadow-sky-500/20">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-base font-bold tracking-tight text-slate-900">
                  GitHub Radar
                </h1>
                <p className="text-xs text-slate-400">
                  每日热门发现 &amp; 全站项目检索
                </p>
              </div>
            </div>

            {/* Primary View Switcher */}
            <div className="inline-flex rounded-xl bg-slate-100/90 p-1 text-xs font-medium">
              <button
                type="button"
                onClick={() => setViewMode("radar")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  viewMode === "radar"
                    ? "bg-white text-sky-700 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Compass className="h-3.5 w-3.5" />
                <span>每日雷达</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("explore")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  viewMode === "explore"
                    ? "bg-white text-sky-700 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Globe2 className="h-3.5 w-3.5" />
                <span>全站探索</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {autoSyncing ? (
              <div className="hidden items-center gap-1.5 rounded-xl bg-sky-50 px-3 py-1.5 text-xs font-medium text-sky-700 md:flex">
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                <span>今日首次打开 · 后台更新中</span>
              </div>
            ) : (
              <div className="hidden items-center gap-3 rounded-xl bg-slate-50 px-3 py-1.5 text-xs text-slate-500 lg:flex">
                <span>
                  {syncedToday ? (
                    <strong className="font-medium text-emerald-600">
                      今日已缓存本地
                    </strong>
                  ) : (
                    <>上次同步：{formatRelativeTime(lastSyncAt)}</>
                  )}
                </span>
                <span className="h-3 w-px bg-slate-200" />
                <span>
                  本地总库{" "}
                  <strong className="font-semibold text-sky-600">
                    {stats.total}
                  </strong>
                </span>
              </div>
            )}

            <button
              type="button"
              disabled={syncing || autoSyncing}
              onClick={() => void handleSync("all")}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-sm font-medium text-white shadow-sm shadow-sky-600/15 transition hover:bg-sky-700 active:scale-[0.99] disabled:opacity-60"
            >
              <RefreshCw
                className={`h-4 w-4 ${syncing || autoSyncing ? "animate-spin" : ""}`}
              />
              <span>
                {syncing || autoSyncing ? "同步中..." : "手动更新"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              title="同步设置与记录"
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-500 transition hover:bg-slate-50 hover:text-slate-800"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed right-5 bottom-5 z-50 max-w-md animate-in fade-in slide-in-from-bottom-2">
          <div
            className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm shadow-lg ${
              toast.type === "success"
                ? "border-emerald-200 bg-white text-emerald-800"
                : "border-rose-200 bg-white text-rose-700"
            }`}
          >
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                toast.type === "success" ? "bg-emerald-500" : "bg-rose-500"
              }`}
            />
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="ml-2 text-slate-400 hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {viewMode === "explore" ? (
          <ExploreView
            refreshKey={exploreRefreshKey}
            onNotify={showToast}
            onDataChanged={() => void fetchProjects()}
          />
        ) : (
          <>
        {/* Tabs + Filters Card */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.02)]">
          {/* Navigation Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {tabs.map((item) => {
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-medium transition ${
                      active
                        ? "bg-sky-50 text-sky-700 ring-1 ring-sky-200/80"
                        : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                    <span
                      className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[11px] ${
                        active
                          ? "bg-sky-100 text-sky-700"
                          : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {item.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Source Type Quick Pill */}
            <div className="inline-flex rounded-xl bg-slate-100/80 p-1 text-xs">
              {(
                [
                  { id: "all", label: "全部榜单" },
                  { id: "daily", label: "飙升新星" },
                  { id: "weekly", label: "近期热门" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSource(item.id)}
                  className={`rounded-lg px-2.5 py-1 font-medium transition ${
                    source === item.id
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-500 hover:text-slate-700"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Search & Dropdown Filters */}
          <div className="mt-3.5 flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索项目名称、中文介绍、英文简介、Topic 标签或笔记..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2 pr-9 pl-10 text-sm text-slate-800 placeholder:text-slate-400 outline-none transition focus:border-sky-400 focus:bg-white focus:ring-2 focus:ring-sky-100"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
              >
                <option value="all">所有语言</option>
                {stats.languages.map((lang) => (
                  <option key={lang.name} value={lang.name}>
                    {lang.name} ({lang.count})
                  </option>
                ))}
              </select>

              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as SortType)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
              >
                <option value="digest">每日简报（按日期分组）</option>
                <option value="velocity">Star 增速最快</option>
                <option value="stars">Star 总数最高</option>
                <option value="newest">最新创建的项目</option>
              </select>
            </div>
          </div>
        </section>

        {/* Results Area */}
        <section className="mt-6">
          {loading ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-44 animate-pulse rounded-2xl border border-slate-200/70 bg-white p-5"
                >
                  <div className="flex items-center gap-3">
                    <div className="h-9 w-9 rounded-xl bg-slate-100" />
                    <div className="space-y-2">
                      <div className="h-4 w-40 rounded bg-slate-100" />
                      <div className="h-3 w-24 rounded bg-slate-100" />
                    </div>
                  </div>
                  <div className="mt-4 space-y-2">
                    <div className="h-3 w-full rounded bg-slate-100" />
                    <div className="h-3 w-4/5 rounded bg-slate-100" />
                  </div>
                </div>
              ))}
            </div>
          ) : projects.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-16 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-50 text-sky-600">
                <Sparkles className="h-6 w-6" />
              </div>
              {stats.total === 0 && stats.ignored === 0 ? (
                <>
                  <h2 className="mt-4 text-base font-semibold text-slate-900">
                    你的 GitHub 雷达还是空的
                  </h2>
                  <p className="mt-1.5 max-w-md text-sm text-slate-500">
                    点击下方按钮，立即从 GitHub 抓取近 7 天飙升新星和近 30 天高热项目，并自动保存到本地数据库中。
                  </p>
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={() => void handleSync("all")}
                    className="mt-5 inline-flex items-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-sky-700 disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`}
                    />
                    <span>
                      {syncing ? "正在抓取 GitHub..." : "一键抓取今日热门项目"}
                    </span>
                  </button>
                </>
              ) : (
                <>
                  <h2 className="mt-4 text-base font-semibold text-slate-900">
                    当前筛选条件下没有匹配的项目
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-500">
                    试试切换标签页、清空搜索关键词，或点击右上角「同步热门项目」获取新数据。
                  </p>
                  {(search || language !== "all" || source !== "all") && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearch("");
                        setLanguage("all");
                        setSource("all");
                      }}
                      className="mt-4 rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
                    >
                      重置筛选条件
                    </button>
                  )}
                </>
              )}
            </div>
          ) : groupedByDate ? (
            <div className="space-y-8">
              {groupedByDate.map(([date, items]) => {
                const unreadInGroup = items.filter((i) => !i.is_read).length;
                return (
                  <div key={date}>
                    <div className="mb-3.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <CalendarDays className="h-4 w-4 text-sky-600" />
                        <h2 className="text-sm font-semibold text-slate-800">
                          {formatDigestDateLabel(date)}
                        </h2>
                        <span className="rounded-full bg-slate-200/70 px-2 py-0.5 text-xs font-medium text-slate-600">
                          {items.length} 个项目
                        </span>
                      </div>

                      {tab !== "ignored" && unreadInGroup > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleMarkDateRead(date)}
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-500 transition hover:bg-white hover:text-sky-600"
                        >
                          <CheckCheck className="h-3.5 w-3.5" />
                          <span>本日全部标为已读 ({unreadInGroup})</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      {items.map((project) => (
                        <ProjectCard
                          key={project.id}
                          project={project}
                          onUpdate={handleUpdateProject}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {projects.map((project) => (
                <ProjectCard
                  key={project.id}
                  project={project}
                  onUpdate={handleUpdateProject}
                />
              ))}
            </div>
          )}
        </section>
          </>
        )}
      </main>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
