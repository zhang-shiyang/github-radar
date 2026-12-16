"use client";

import { useState } from "react";
import {
  Bookmark,
  Check,
  ExternalLink,
  EyeOff,
  Flame,
  GitFork,
  Globe,
  MessageSquareText,
  RotateCcw,
  Star,
  TrendingUp,
} from "lucide-react";
import {
  formatNumber,
  formatRelativeTime,
  getLanguageColor,
} from "@/lib/format";
import type { ProjectRecord } from "@/types/project";

interface ProjectCardProps {
  project: ProjectRecord;
  onUpdate: (
    id: number,
    updates: {
      is_starred?: boolean;
      is_read?: boolean;
      is_ignored?: boolean;
      note?: string;
    }
  ) => Promise<void>;
}

export function ProjectCard({ project, onUpdate }: ProjectCardProps) {
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState(project.note || "");
  const [savingNote, setSavingNote] = useState(false);

  const handleOpenRepo = () => {
    if (!project.is_read && !project.is_ignored) {
      void onUpdate(project.id, { is_read: true });
    }
  };

  const handleSaveNote = async () => {
    setSavingNote(true);
    try {
      await onUpdate(project.id, { note: noteDraft.trim() });
      setEditingNote(false);
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <article
      className={`group relative flex flex-col justify-between rounded-2xl border bg-white p-5 transition-all duration-200 ${
        project.is_read && !project.is_starred
          ? "border-slate-200/70 bg-white/75"
          : "border-slate-200/90 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-sky-300/90 hover:shadow-[0_6px_20px_-6px_rgba(14,165,233,0.14)]"
      }`}
    >
      <div>
        {/* Top Row: Owner + Repo Name + Source Badge */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={project.owner_avatar}
              alt={project.owner_login}
              className="h-9 w-9 shrink-0 rounded-xl border border-slate-100 bg-slate-50 object-cover"
              loading="lazy"
            />
            <div className="min-w-0">
              <a
                href={project.html_url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleOpenRepo}
                className={`inline-flex max-w-full items-center gap-1.5 text-[15px] font-semibold tracking-tight transition-colors ${
                  project.is_read
                    ? "text-slate-600 hover:text-sky-600"
                    : "text-slate-900 hover:text-sky-600"
                }`}
              >
                <span className="truncate">{project.full_name}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-70" />
              </a>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                <span>创建于 {formatRelativeTime(project.repo_created_at)}</span>
                {project.velocity_score > 0 && (
                  <span className="inline-flex items-center gap-0.5 font-medium text-emerald-600">
                    <TrendingUp className="h-3 w-3" />
                    +{formatNumber(Math.round(project.velocity_score))}/天
                  </span>
                )}
                {project.stars_delta > 0 && (
                  <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700">
                    收录后 +{formatNumber(project.stars_delta)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ${
              project.source_tag === "daily"
                ? "bg-orange-50 text-orange-600 ring-1 ring-orange-200/70"
                : project.source_tag === "explore"
                  ? "bg-violet-50 text-violet-600 ring-1 ring-violet-200/70"
                  : "bg-sky-50 text-sky-600 ring-1 ring-sky-200/70"
            }`}
          >
            {project.source_tag === "daily" ? (
              <>
                <Flame className="h-3 w-3" />
                飙升新星
              </>
            ) : project.source_tag === "explore" ? (
              <>
                <Globe className="h-3 w-3" />
                全站收录
              </>
            ) : (
              <>
                <TrendingUp className="h-3 w-3" />
                近期热门
              </>
            )}
          </span>
        </div>

        {/* Chinese Summary Only */}
        <p
          className={`mt-3 text-sm leading-relaxed ${
            project.is_read ? "text-slate-500" : "text-slate-700"
          }`}
        >
          {project.zh_summary ||
            project.description ||
            "暂无项目简介，点击下方「跳转 GitHub」查看详情。"}
        </p>

        {/* Saved Note Preview */}
        {project.note && !editingNote && (
          <div
            onClick={() => {
              setNoteDraft(project.note);
              setEditingNote(true);
            }}
            className="mt-3 cursor-pointer rounded-xl border border-amber-200/70 bg-amber-50/50 px-3 py-2 text-xs leading-relaxed text-amber-900/90 transition hover:bg-amber-50"
          >
            <span className="font-medium text-amber-700">笔记：</span>
            {project.note}
          </div>
        )}

        {/* Note Editor */}
        {editingNote && (
          <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50/30 p-2.5">
            <textarea
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              rows={2}
              placeholder="记录一下这个项目的亮点或用途..."
              className="w-full resize-none rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-sky-400"
            />
            <div className="mt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditingNote(false);
                  setNoteDraft(project.note || "");
                }}
                className="rounded-lg px-2.5 py-1 text-xs text-slate-500 hover:bg-slate-100"
              >
                取消
              </button>
              <button
                type="button"
                disabled={savingNote}
                onClick={handleSaveNote}
                className="rounded-lg bg-sky-600 px-3 py-1 text-xs font-medium text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {savingNote ? "保存中..." : "保存"}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Row: Stats + Actions */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <div className="flex items-center gap-3.5 text-xs text-slate-500">
          {project.language && (
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: getLanguageColor(project.language) }}
              />
              {project.language}
            </span>
          )}
          <span className="inline-flex items-center gap-1 font-medium text-slate-700">
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
            {formatNumber(project.stars)}
          </span>
          <span className="inline-flex items-center gap-1">
            <GitFork className="h-3.5 w-3.5 text-slate-400" />
            {formatNumber(project.forks)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <a
            href={project.html_url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleOpenRepo}
            className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2.5 py-1.5 text-xs font-medium text-sky-700 ring-1 ring-sky-200/80 transition hover:bg-sky-100"
          >
            <span>跳转 GitHub</span>
            <ExternalLink className="h-3 w-3" />
          </a>

          {project.homepage && (
            <a
              href={project.homepage}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleOpenRepo}
              title={project.homepage}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-50 px-2 py-1.5 text-xs font-medium text-slate-600 ring-1 ring-slate-200/80 transition hover:bg-slate-100 hover:text-slate-900"
            >
              <Globe className="h-3 w-3" />
              <span>官网</span>
            </a>
          )}

          <button
            type="button"
            onClick={() => {
              setNoteDraft(project.note || "");
              setEditingNote((v) => !v);
            }}
            title="写笔记"
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs transition ${
              project.note
                ? "bg-amber-50 text-amber-700 hover:bg-amber-100"
                : "text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            }`}
          >
            <MessageSquareText className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() =>
              void onUpdate(project.id, { is_starred: !project.is_starred })
            }
            title={project.is_starred ? "取消收藏" : "收藏项目"}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
              project.is_starred
                ? "bg-amber-50 text-amber-600 ring-1 ring-amber-200/80 hover:bg-amber-100"
                : "text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            }`}
          >
            <Bookmark
              className={`h-3.5 w-3.5 ${
                project.is_starred ? "fill-amber-500 text-amber-500" : ""
              }`}
            />
            <span>{project.is_starred ? "已收藏" : "收藏"}</span>
          </button>

          {!project.is_ignored ? (
            <>
              <button
                type="button"
                onClick={() =>
                  void onUpdate(project.id, { is_read: !project.is_read })
                }
                title={project.is_read ? "标为未读" : "标为已读"}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                  project.is_read
                    ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                    : "text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                }`}
              >
                <Check className="h-3.5 w-3.5" />
                <span>{project.is_read ? "已读" : "标已读"}</span>
              </button>

              <button
                type="button"
                onClick={() => void onUpdate(project.id, { is_ignored: true })}
                title="忽略隐藏"
                className="inline-flex items-center rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-500"
              >
                <EyeOff className="h-3.5 w-3.5" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => void onUpdate(project.id, { is_ignored: false })}
              title="恢复显示"
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-sky-50 hover:text-sky-600"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>恢复</span>
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
