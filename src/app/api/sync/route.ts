import { NextRequest, NextResponse } from "next/server";
import { getRecentSyncLogs, getSetting } from "@/lib/db";
import {
  backfillChineseSummaries,
  syncTrendingProjects,
} from "@/lib/github";

export async function GET() {
  try {
    const logs = getRecentSyncLogs(10);
    const lastSyncAt = getSetting("last_sync_at");
    return NextResponse.json({ logs, lastSyncAt });
  } catch (error) {
    console.error("GET /api/sync error:", error);
    return NextResponse.json(
      { error: "读取同步记录失败" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    let mode: "daily" | "weekly" | "all" | "auto" | "translate" = "all";
    let language: string | undefined;
    let force = false;

    try {
      const body = (await request.json()) as {
        mode?: "daily" | "weekly" | "all" | "auto" | "translate";
        language?: string;
        force?: boolean;
      };
      if (
        body.mode &&
        ["daily", "weekly", "all", "auto", "translate"].includes(body.mode)
      ) {
        mode = body.mode;
      }
      if (body.language && body.language !== "all") {
        language = body.language;
      }
      if (typeof body.force === "boolean") {
        force = body.force;
      }
    } catch {
      // Allow empty POST body
    }

    if (mode === "translate") {
      const translated = await backfillChineseSummaries();
      return NextResponse.json({ ok: true, translated });
    }

    const result = await syncTrendingProjects({ mode, language, force });
    if (!result.skipped) {
      await backfillChineseSummaries();
    }
    return NextResponse.json({ ok: true, result });
  } catch (error) {
    console.error("POST /api/sync error:", error);
    const message =
      error instanceof Error ? error.message : "抓取 GitHub 项目失败";
    return NextResponse.json({ ok: false, error: message }, { status: 502 });
  }
}
