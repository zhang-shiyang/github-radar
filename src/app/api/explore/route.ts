import { NextRequest, NextResponse } from "next/server";
import { listLocalCatalog, saveExploreRepoToRadar } from "@/lib/db";
import { exploreGitHubRepos } from "@/lib/github";

// GET: Instant local SQLite catalog search (zero network latency, zero rate limit)
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const query = searchParams.get("q") || "";
    const topic = searchParams.get("topic") || "all";
    const language = searchParams.get("language") || "all";
    const minStarsRaw = Number(searchParams.get("minStars") || "0");
    const minStars =
      Number.isFinite(minStarsRaw) && minStarsRaw > 0 ? minStarsRaw : 0;
    const sortParam = searchParams.get("sort") || "stars";
    const sort = (["stars", "updated", "forks", "newest"].includes(sortParam)
      ? sortParam
      : "stars") as "stars" | "updated" | "forks" | "newest";
    const pageRaw = Number(searchParams.get("page") || "1");
    const page =
      Number.isFinite(pageRaw) && pageRaw > 0 ? Math.floor(pageRaw) : 1;

    const result = listLocalCatalog({
      query,
      topic,
      language,
      minStars,
      sort,
      page,
      perPage: 20,
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error("GET /api/explore error:", error);
    return NextResponse.json(
      { error: "本地项目索引查询失败" },
      { status: 500 }
    );
  }
}

// POST: Optional on-demand live GitHub search that imports results into local SQLite
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      q?: string;
      topic?: string;
      language?: string;
      minStars?: number;
      sort?: "stars" | "updated" | "forks" | "best-match";
    };

    const live = await exploreGitHubRepos({
      query: body.q || "",
      topic: body.topic || "all",
      language: body.language || "all",
      minStars: body.minStars || 0,
      sort: body.sort || (body.q?.trim() ? "best-match" : "stars"),
      page: 1,
      perPage: 15,
    });

    let imported = 0;
    for (const repo of live.items) {
      saveExploreRepoToRadar(repo, { star: repo.is_starred });
      imported++;
    }

    return NextResponse.json({
      ok: true,
      imported,
      rawTotalCount: live.rawTotalCount,
    });
  } catch (error) {
    console.error("POST /api/explore error:", error);
    const message =
      error instanceof Error ? error.message : "在线搜索 GitHub 失败";
    return NextResponse.json({ ok: false, error: message }, { status: 502 });
  }
}
