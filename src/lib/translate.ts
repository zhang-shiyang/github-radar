const CJK_REGEX = /[\u4e00-\u9fff]/g;

function hasEnoughChinese(text: string): boolean {
  const matches = text.match(CJK_REGEX);
  if (!matches) return false;
  return matches.length >= 6 || matches.length / text.length >= 0.25;
}

function cleanText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function buildFallbackChineseSummary(params: {
  language: string | null;
  topics: string[];
}): string {
  const parts: string[] = [];
  if (params.language) {
    parts.push(`基于 ${params.language} 开发的开源项目`);
  } else {
    parts.push("开源项目");
  }
  if (params.topics.length > 0) {
    parts.push(`，主要涉及 ${params.topics.slice(0, 3).join(" / ")} 领域`);
  }
  return `${parts.join("")}。`;
}

export async function generateChineseSummary(params: {
  description: string | null;
  language: string | null;
  topics: string[];
}): Promise<string> {
  const raw = params.description ? cleanText(params.description) : "";
  if (!raw) {
    return buildFallbackChineseSummary({
      language: params.language,
      topics: params.topics,
    });
  }

  if (hasEnoughChinese(raw)) {
    return raw.length > 140 ? `${raw.slice(0, 140)}…` : raw;
  }

  const input = raw.length > 420 ? raw.slice(0, 420) : raw;

  try {
    const url = new URL("https://api.mymemory.translated.net/get");
    url.searchParams.set("q", input);
    url.searchParams.set("langpair", "en|zh-CN");
    url.searchParams.set("de", "github-radar-local@users.noreply.github.com");

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(url.toString(), {
      signal: controller.signal,
      cache: "no-store",
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = (await res.json()) as {
        responseStatus?: number;
        responseData?: { translatedText?: string };
      };
      const translated = data?.responseData?.translatedText
        ? cleanText(data.responseData.translatedText)
        : "";

      if (
        translated &&
        !translated.toUpperCase().includes("MYMEMORY WARNING") &&
        !translated.toUpperCase().includes("QUERY LENGTH LIMIT")
      ) {
        return translated.length > 160
          ? `${translated.slice(0, 160)}…`
          : translated;
      }
    }
  } catch {
    // Network or timeout error; fall through to fallback
  }

  return buildFallbackChineseSummary({
    language: params.language,
    topics: params.topics,
  });
}

export async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  async function runWorker() {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      results[current] = await worker(items[current]);
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => runWorker()
  );
  await Promise.all(workers);
  return results;
}
