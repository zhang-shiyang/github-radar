"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  CloudDownload,
  Database,
  Loader2,
  Search,
  X,
} from "lucide-react";
import { ProjectCard } from "@/components/ProjectCard";
import type { ProjectRecord } from "@/types/project";

interface ExploreViewProps {
  refreshKey: number;
  onNotify: (type: "success" | "error", text: string) => void;
  onDataChanged: () => void;
}

const CURATED_TOPICS = [
  { id: "all", label: "全部项目总览" },
  { id: "ai", label: "AI 人工智能" },
  { id: "ai-agent", label: "AI Agent" },
  { id: "llm", label: "大模型 LLM" },
  { id: "frontend", label: "前端 / Web" },
  { id: "developer-tools", label: "效率工具" },
  { id: "self-hosted", label: "开源自托管" },
  { id: "mcp", label: "MCP 生态" },
];

export function ExploreView({
  refreshKey,
  onNotify,
  onDataChanged,
}: ExploreViewProps) {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [topic, setTopic] = useState("all");
  const [language, setLanguage] = useState("all");
  const [minStars, setMinStars] = useState("0");
  const [sort, setSort] = useState<"stars" | "updated" | "forks" | "newest">(
    "stars"
  );
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<ProjectRecord[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [totalCatalogCount, setTotalCatalogCount] = useState(0);
  const [languages, setLanguages] = useState<{ name: string; count: number }[]>(
    []
  );
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);

  // Instant local debounce (120ms)
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
      setPage(1);
    }, 120);
    return () => clearTimeout(timer);
  }, [query]);

  const fetchLocalCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        q: debouncedQuery.trim(),
        topic,
        language,
        minStars,
        sort,
        page: String(page),
      });
      const res = await fetch(`/api/explore?${params.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error("读取本地项目库失败");
      const data = (await res.json()) as {
        items: ProjectRecord[];
        totalCount: number;
        totalCatalogCount: number;
        hasMore: boolean;
        languages: { name: string; count: number }[];
      };
      setItems(data.items || []);
      setTotalCount(data.totalCount || 0);
      setTotalCatalogCount(data.totalCatalogCount || 0);
      setHasMore(Boolean(data.hasMore));
      setLanguages(data.languages || []);
    } catch {
      onNotify("error", "读取本地项目库失败，请稍后重试。");
    } finally {
      setLoading(false);
    }
  }, [debouncedQuery, topic, language, minStars, sort, page, onNotify]);

  useEffect(() => {
    void fetchLocalCatalog();
  }, [fetchLocalCatalog, refreshKey]);

  const handleUpdateProject = async (
    id: number,
    updates: {
      is_starred?: boolean;
      is_read?: boolean;
      is_ignored?: boolean;
      note?: string;
    }
  ) => {
    setItems((prev) =>
      prev
        .map((p) => (p.id === id ? { ...p, ...updates } : p))
        .filter((p) => !p.is_ignored)
    );
    try {
      const res = await fetch(`/api/projects/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      });
      if (!res.ok) throw new Error("更新失败");
      onDataChanged();
    } catch {
      onNotify("error", "更新状态失败");
      void fetchLocalCatalog();
    }
  };

  // Optional on-demand live GitHub fetch for keywords not yet in local DB
  const handleLiveImport = async () => {
    setImporting(true);
    try {
      const res = await fetch("/api/explore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          q: query.trim(),
          topic,
          language,
          minStars: Number(minStars) || 0,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        imported?: number;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "在线检索失败");
      }
      onNotify(
        "success",
        `已从 GitHub 在线补充 ${data.imported || 0} 个项目到本地高速库！`
      );
      setPage(1);
      await fetchLocalCatalog();
      onDataChanged();
    } catch (error) {
      onNotify(
        "error",
        error instanceof Error ? error.message : "在线检索 GitHub 失败"
      );
    } finally {
      setImporting(false);
    }
  };

  return (
    <div>
      {/* Search & Local Index Controls */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.02)]">
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="输入关键词高速检索本地总库（支持中英文、多关键词空格分隔）..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2.5 pr-9 pl-10 text-sm text-slate-800 placeholder:text-slate-400 outline-none transition focus:border-sky-400 focus:bg-white focus:ring-2 focus:ring-sky-100"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={importing}
            onClick={() => void handleLiveImport()}
            title="从 GitHub 在线抓取当前关键词的更多项目并保存到本地"
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50/80 px-4 py-2.5 text-sm font-medium text-sky-700 transition hover:bg-sky-100 disabled:opacity-60"
          >
            {importing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CloudDownload className="h-4 w-4" />
            )}
            <span>{importing ? "正在在线抓取..." : "在线补充搜索"}</span>
          </button>
        </div>

        {/* Curated Topic Chips */}
        <div className="mt-3.5 flex flex-wrap items-center gap-1.5 border-b border-slate-100 pb-3.5">
          {CURATED_TOPICS.map((t) => {
            const active = topic === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTopic(t.id);
                  setPage(1);
                }}
                className={`rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? "bg-sky-50 text-sky-700 ring-1 ring-sky-200/80"
                    : "bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Language / Min Stars / Sort + Local Index Pill */}
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={language}
              onChange={(e) => {
                setLanguage(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-sky-400"
            >
              <option value="all">全部语言</option>
              {languages.map((lang) => (
                <option key={lang.name} value={lang.name}>
                  {lang.name} ({lang.count})
                </option>
              ))}
            </select>

            <select
              value={minStars}
              onChange={(e) => {
                setMinStars(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-sky-400"
            >
              <option value="0">Star 数不限</option>
              <option value="100">100+ Stars</option>
              <option value="1000">1,000+ Stars</option>
              <option value="5000">5,000+ Stars</option>
              <option value="20000">20,000+ Stars</option>
            </select>

            <select
              value={sort}
              onChange={(e) => {
                setSort(
                  e.target.value as "stars" | "updated" | "forks" | "newest"
                );
                setPage(1);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-sky-400"
            >
              <option value="stars">按 Star 最多排序</option>
              <option value="updated">按最近更新排序</option>
              <option value="forks">按 Fork 最多排序</option>
              <option value="newest">按最新创建排序</option>
            </select>
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
            <Database className="h-3.5 w-3.5" />
            <span>
              本地高速检索 · 当前匹配 {totalCount} / 总库 {totalCatalogCount} 个
            </span>
          </div>
        </div>
      </section>

      {/* Results Grid */}
      <section className="mt-6">
        {loading && items.length === 0 ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-36 animate-pulse rounded-2xl border border-slate-200/70 bg-white p-5"
              />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-16 text-center">
            <p className="text-base font-semibold text-slate-800">
              本地总库里暂时没有匹配「{query || topic}」的项目
            </p>
            <p className="mt-1.5 max-w-md text-sm text-slate-500">
              可以点击下方按钮直接去 GitHub 在线抓取相关项目，抓取后会自动保存到本地库，下次搜索就能秒开。
            </p>
            <button
              type="button"
              disabled={importing}
              onClick={() => void handleLiveImport()}
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-sky-700 disabled:opacity-60"
            >
              {importing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CloudDownload className="h-4 w-4" />
              )}
              <span>
                {importing ? "正在在线检索..." : "去 GitHub 在线搜并存入本地"}
              </span>
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {items.map((project) => (
                <ProjectCard
                  key={project.id}
                  project={project}
                  onUpdate={handleUpdateProject}
                />
              ))}
            </div>

            {totalCount > 20 && (
              <div className="mt-6 flex items-center justify-center gap-3">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => {
                    setPage((p) => Math.max(1, p - 1));
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                  <span>上一页</span>
                </button>
                <span className="text-xs font-medium text-slate-500">
                  第 {page} / {Math.max(1, Math.ceil(totalCount / 20))} 页
                </span>
                <button
                  type="button"
                  disabled={!hasMore}
                  onClick={() => {
                    setPage((p) => p + 1);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"
                >
                  <span>下一页</span>
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
