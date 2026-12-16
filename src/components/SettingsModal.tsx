"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, KeyRound, X, XCircle } from "lucide-react";
import { formatRelativeTime } from "@/lib/format";
import type { SyncLogRecord } from "@/types/project";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export function SettingsModal({ open, onClose }: SettingsModalProps) {
  const [tokenInput, setTokenInput] = useState("");
  const [hasToken, setHasToken] = useState(false);
  const [maskedToken, setMaskedToken] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState("");
  const [logs, setLogs] = useState<SyncLogRecord[]>([]);

  useEffect(() => {
    if (!open) return;
    setSavedNotice("");
    setTokenInput("");

    void (async () => {
      try {
        const [settingsRes, syncRes] = await Promise.all([
          fetch("/api/settings"),
          fetch("/api/sync"),
        ]);
        if (settingsRes.ok) {
          const s = (await settingsRes.json()) as {
            hasToken: boolean;
            maskedToken: string;
          };
          setHasToken(s.hasToken);
          setMaskedToken(s.maskedToken);
        }
        if (syncRes.ok) {
          const data = (await syncRes.json()) as { logs: SyncLogRecord[] };
          setLogs(data.logs || []);
        }
      } catch {
        // ignore modal fetch error
      }
    })();
  }, [open]);

  if (!open) return null;

  const handleSaveToken = async (value: string) => {
    setSaving(true);
    setSavedNotice("");
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ githubToken: value }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          hasToken: boolean;
          maskedToken: string;
        };
        setHasToken(data.hasToken);
        setMaskedToken(data.maskedToken);
        setTokenInput("");
        setSavedNotice(value ? "Token 已保存到本地数据库" : "已清除 Token");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <h2 className="text-base font-semibold text-slate-900">
            同步设置与记录
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-6 px-6 py-5">
          {/* GitHub Token */}
          <div>
            <div className="flex items-center gap-2 text-sm font-medium text-slate-800">
              <KeyRound className="h-4 w-4 text-sky-600" />
              <span>GitHub Personal Access Token（可选）</span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              不填也可以直接抓取（每分钟最多 10 次搜索请求）。如果频繁刷新遇到限流，填入一个无需特殊权限的公开
              Token 即可提升至 30 次/分钟，仅保存在本地 SQLite 数据库中。
            </p>

            {hasToken && (
              <div className="mt-2.5 flex items-center justify-between rounded-xl bg-emerald-50/70 px-3 py-2 text-xs text-emerald-800">
                <span>当前已配置：{maskedToken}</span>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveToken("")}
                  className="font-medium text-rose-600 hover:underline"
                >
                  清除
                </button>
              </div>
            )}

            <div className="mt-3 flex gap-2">
              <input
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
                className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
              />
              <button
                type="button"
                disabled={saving || !tokenInput.trim()}
                onClick={() => void handleSaveToken(tokenInput.trim())}
                className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-sky-700 disabled:opacity-50"
              >
                保存
              </button>
            </div>
            {savedNotice && (
              <p className="mt-1.5 text-xs text-emerald-600">{savedNotice}</p>
            )}
          </div>

          {/* Recent Sync Logs */}
          <div>
            <h3 className="text-sm font-medium text-slate-800">最近同步记录</h3>
            {logs.length === 0 ? (
              <p className="mt-2 text-xs text-slate-400">暂无同步记录</p>
            ) : (
              <div className="mt-2 max-h-48 space-y-2 overflow-y-auto pr-1">
                {logs.map((log) => (
                  <div
                    key={log.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                  >
                    <div className="flex items-start gap-2">
                      {log.status === "success" ? (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                      ) : (
                        <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-500" />
                      )}
                      <span className="text-slate-600">
                        {log.message || "同步完成"}
                      </span>
                    </div>
                    <span className="shrink-0 text-slate-400">
                      {formatRelativeTime(log.synced_at)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
