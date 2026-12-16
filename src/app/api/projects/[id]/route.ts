import { NextRequest, NextResponse } from "next/server";
import { deleteProject, updateProjectState } from "@/lib/db";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const numericId = Number(id);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      return NextResponse.json({ error: "无效的项目 ID" }, { status: 400 });
    }

    const body = (await request.json()) as {
      is_starred?: boolean;
      is_read?: boolean;
      is_ignored?: boolean;
      note?: string;
    };

    const updated = updateProjectState(numericId, body);
    if (!updated) {
      return NextResponse.json({ error: "未找到该项目" }, { status: 404 });
    }

    return NextResponse.json({ project: updated });
  } catch (error) {
    console.error("PATCH /api/projects/[id] error:", error);
    return NextResponse.json(
      { error: "更新项目状态失败" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const numericId = Number(id);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      return NextResponse.json({ error: "无效的项目 ID" }, { status: 400 });
    }

    const removed = deleteProject(numericId);
    if (!removed) {
      return NextResponse.json({ error: "未找到该项目" }, { status: 404 });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/projects/[id] error:", error);
    return NextResponse.json(
      { error: "删除项目失败" },
      { status: 500 }
    );
  }
}
