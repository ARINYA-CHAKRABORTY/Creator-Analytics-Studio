import {
  formats,
  iso,
  platformOf,
  type Format,
  type Platform,
} from "../../../src/shared";
import type { SyncedPostInput } from "./providers";

function parseCsvRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((v) => v.trim() !== "")) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((v) => v.trim() !== "")) rows.push(row);
  return rows;
}

function parseNumber(raw?: string): number | null {
  if (!raw) return null;
  const trimmed = raw.trim().replaceAll(",", "").replace(/%$/, "");
  if (!trimmed || /^(unavailable|n\/a|null|-|--)$/i.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

function parseDateValue(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  const parsed = Date.parse(trimmed);
  if (!Number.isNaN(parsed)) return iso(parsed);
  return null;
}

function normalizePlatform(
  raw: string | undefined,
  fallback: Platform,
): Platform {
  if (!raw) return fallback;
  const lower = raw.trim().toLowerCase();
  if (lower.includes("youtube") || lower === "yt") return "YouTube";
  if (lower.includes("instagram") || lower === "ig") return "Instagram";
  return fallback;
}

function normalizeFormat(
  raw: string | undefined,
  platform: Platform,
  durationSec: number | null,
  fallback?: Format,
): Format {
  if (raw) {
    const lower = raw.trim().toLowerCase();
    const exact = formats.find((f) => f.toLowerCase() === lower);
    if (exact && platformOf(exact) === platform) return exact;
    if (lower.includes("trial")) return "Trial Reel";
    if (lower.includes("carousel")) return "Carousel";
    if (lower.includes("reel")) return "Reel";
    if (lower.includes("short")) return "Short";
    if (lower.includes("long") || lower.includes("video")) {
      return platform === "YouTube" ? "Long-form video" : "Reel";
    }
  }
  if (platform === "YouTube" && durationSec != null) {
    return durationSec <= 180 ? "Short" : "Long-form video";
  }
  if (fallback && platformOf(fallback) === platform) return fallback;
  return platform === "YouTube" ? "Long-form video" : "Reel";
}

/**
 * Parse YouTube Studio, Instagram Insights, or generic creator analytics CSV exports
 * into normalized post records. Missing metric cells become null.
 */
export function parseAnalyticsCsv(
  csvText: string,
  defaults: {
    platform?: Platform;
    format?: Format;
    topic?: string;
  } = {},
): { posts: SyncedPostInput[]; skipped: number } {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    return { posts: [], skipped: 0 };
  }

  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const indexMap = new Map<string, number>();
  headers.forEach((h, i) => indexMap.set(h, i));

  const pick = (row: string[], names: string[]): string | undefined => {
    for (const name of names) {
      const idx = indexMap.get(name);
      if (idx != null && row[idx] != null && row[idx].trim() !== "") {
        return row[idx].trim();
      }
    }
    return undefined;
  };

  const posts: SyncedPostInput[] = [];
  let skipped = 0;

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const videoCol = pick(row, ["video", "video id", "post id", "media id"]);
    if (videoCol && /^total$/i.test(videoCol)) {
      skipped++;
      continue;
    }

    const title = pick(row, [
      "video title",
      "content title",
      "title",
      "caption",
      "description",
      "post",
    ]);
    const date = parseDateValue(
      pick(row, [
        "video publish time",
        "publish time",
        "published_at",
        "published at",
        "date",
        "timestamp",
      ]),
    );

    if (!title || !date) {
      skipped++;
      continue;
    }

    const platform = normalizePlatform(
      pick(row, ["platform"]),
      defaults.platform ??
        (indexMap.has("video title") || indexMap.has("watch time (hours)")
          ? "YouTube"
          : "Instagram"),
    );

    const durationSec = parseNumber(pick(row, ["duration", "duration (sec)"]));
    const format = normalizeFormat(
      pick(row, ["format", "media_product_type", "post type", "type"]),
      platform,
      durationSec,
      defaults.format,
    );

    const topic =
      pick(row, ["topic", "tag", "category"]) ||
      title.match(/#([\p{L}\p{N}_]+)/u)?.[1] ||
      defaults.topic ||
      "Untagged";

    const watchHours = parseNumber(pick(row, ["watch time (hours)"]));
    const watchMinutesDirect = parseNumber(
      pick(row, ["watch_minutes", "watch minutes", "minutes"]),
    );
    const watchMinutes =
      watchMinutesDirect ?? (watchHours != null ? Math.round(watchHours * 60) : null);

    const rawUrl = pick(row, ["url", "link", "permalink"]);
    const url =
      rawUrl ||
      (platform === "YouTube" && videoCol && !videoCol.includes(" ")
        ? `https://www.youtube.com/watch?v=${videoCol}`
        : null);

    const externalId = videoCol
      ? `${platform === "YouTube" ? "yt" : "ig"}_${videoCol}`
      : `csv_${platform}_${date}_${title.slice(0, 40)}`;

    posts.push({
      external_id: externalId,
      title: title.slice(0, 200),
      platform,
      format,
      topic: topic.slice(0, 100),
      date,
      url,
      metrics: {
        views: parseNumber(pick(row, ["views", "plays"])),
        reach: parseNumber(pick(row, ["reach", "accounts reached"])),
        discovery: parseNumber(
          pick(row, [
            "non_follower_reach",
            "non-follower reach",
            "discovery",
          ]),
        ),
        shares: parseNumber(pick(row, ["shares"])),
        saves: parseNumber(pick(row, ["saves", "saved"])),
        likes: parseNumber(pick(row, ["likes"])),
        comments: parseNumber(pick(row, ["comments", "comments added"])),
        followers: parseNumber(
          pick(row, ["followers_gained", "followers", "follows"]),
        ),
        subs: parseNumber(
          pick(row, ["subscribers_gained", "subscribers", "subs"]),
        ),
        retention: parseNumber(
          pick(row, [
            "average percentage viewed (%)",
            "avg_view_percentage",
            "retention",
            "average % viewed",
          ]),
        ),
        ctr: parseNumber(
          pick(row, ["impressions click-through rate (%)", "ctr"]),
        ),
        minutes: watchMinutes,
      },
    });
  }

  return { posts, skipped };
}
