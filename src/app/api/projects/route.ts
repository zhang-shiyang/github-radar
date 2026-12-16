import { NextRequest, NextResponse } from "next/server";
import {
  getProjectStats,
  getSetting,
  listProjects,
  markDateAsRead,
  needsDailySync,
  saveExploreRepoToRadar,
  type ProjectQueryOptions,
} from "@/lib/db";
import type { ExploreRepoItem } from "@/types/project";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const tabParam = searchParams.get("tab") || "all";
    const sortParam = searchParams.get("sort") || "digest";
    const sourceParam = searchParams.get("source") || "all";

    const options: ProjectQueryOptions = {
      tab: (["all", "unread", "starred", "ignored"].includes(tabParam)
        ? tabParam
        : "all") as ProjectQueryOptions["tab"],
      search: searchParams.get("search") || "",
      language: searchParams.get("language") || "all",
      source: (["all", "daily", "weekly"].includes(sourceParam)
        ? sourceParam
        : "all") as ProjectQueryOptions["source"],
      sort: (["digest", "stars", "velocity", "newest"].includes(sortParam)
        ? sortParam
        : "digest") as ProjectQueryOptions["sort"],
    };

    const projects = listProjects(options);
    const stats = getProjectStats();
    const lastSyncAt = getSetting("last_sync_at");

    return NextResponse.json({
      projects,
      stats,
      lastSyncAt,
      needsDailySync: needsDailySync(),
      lastAutoSyncDate: getSetting("last_auto_sync_date"),
    });
  } catch (error) {
    console.error("GET /api/projects error:", error);
    return NextResponse.json(
      { error: "读取项目列表失败" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      action?: string;
      date?: string;
      repo?: ExploreRepoItem;
      star?: boolean;
    };

    if (body.action === "mark_date_read" && body.date) {
      const updated = markDateAsRead(body.date);
      return NextResponse.json({ ok: true, updated });
    }

    if (body.action === "save_repo" && body.repo) {
      const saved = saveExploreRepoToRadar(body.repo, {
        star: Boolean(body.star),
      });
      return NextResponse.json({ ok: true, project: saved });
    }

    return NextResponse.json({ error: "不支持的操作" }, { status: 400 });
  } catch (error) {
    console.error("POST /api/projects error:", error);
    return NextResponse.json(
      { error: "批量操作失败" },
      { status: 500 }
    );
  }
}
