const LANGUAGE_COLORS: Record<string, string> = {
  TypeScript: "#3178c6",
  JavaScript: "#eab308",
  Python: "#3572a5",
  Rust: "#dea584",
  Go: "#00add8",
  Java: "#b07219",
  "C++": "#f34b7d",
  C: "#555555",
  "C#": "#178600",
  Swift: "#f05138",
  Kotlin: "#a97bff",
  Ruby: "#701516",
  PHP: "#4f5d95",
  Vue: "#41b883",
  Shell: "#89e051",
  Dart: "#00b4ab",
  HTML: "#e34c26",
  CSS: "#563d7c",
  Jupyter: "#da5b0b",
  "Jupyter Notebook": "#da5b0b",
  Zig: "#ec915c",
};

export function getLanguageColor(language: string | null): string {
  if (!language) return "#94a3b8";
  return LANGUAGE_COLORS[language] || "#64748b";
}

export function formatNumber(num: number): string {
  if (num >= 10000) {
    return `${(num / 1000).toFixed(1)}k`;
  }
  if (num >= 1000) {
    return `${(num / 1000).toFixed(1)}k`;
  }
  return String(num);
}

export function formatRelativeTime(isoString: string | null): string {
  if (!isoString) return "尚未同步";
  const ms = Date.parse(isoString);
  if (Number.isNaN(ms)) return isoString;
  const diffSec = Math.floor((Date.now() - ms) / 1000);
  if (diffSec < 60) return "刚刚";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return `${diffDay} 天前`;
  const diffMonth = Math.floor(diffDay / 30);
  if (diffMonth < 12) return `${diffMonth} 个月前`;
  return `${Math.floor(diffMonth / 12)} 年前`;
}

export function formatDigestDateLabel(dateStr: string): string {
  const now = new Date();
  const toYmd = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate()
    ).padStart(2, "0")}`;

  const today = toYmd(now);
  const yesterday = toYmd(new Date(now.getTime() - 24 * 60 * 60 * 1000));

  if (dateStr === today) return `今天 · ${dateStr}`;
  if (dateStr === yesterday) return `昨天 · ${dateStr}`;
  return dateStr;
}
