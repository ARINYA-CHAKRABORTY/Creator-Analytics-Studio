import {
  day,
  iso,
  type Format,
  type Platform,
  type Post,
  type Trend,
} from "../../../src/shared";

type Params = Record<string, string>;

export interface Token {
  access_token: string;
  refresh_token?: string;
  expires: number;
}

export interface SyncedPostInput {
  external_id: string;
  title: string;
  platform: Platform;
  format: Format;
  topic: string;
  date: string;
  url?: string | null;
  metrics: Post["metrics"];
}

export interface SyncBatch {
  posts: SyncedPostInput[];
  warning: string;
  account: string;
}

export interface ProviderConfig {
  client_id: string;
  client_secret: string;
  redirect_uri: string;
  token_url: string;
}

async function fetchJson(url: string, init: RequestInit = {}): Promise<any> {
  const res = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    throw new Error(`Provider returned HTTP ${res.status}`);
  }
  return res.json();
}

const getJson = (url: string, params: Params, token: string) =>
  fetchJson(`${url}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

const postForm = (url: string, params: Params) =>
  fetchJson(url, {
    method: "POST",
    body: new URLSearchParams(params),
  });

const GOOGLE_API = "https://www.googleapis.com/youtube/v3/";
const GOOGLE_OAUTH_TOKEN = "https://oauth2.googleapis.com/token";

export const youtube = {
  authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
  authParams: {
    scope:
      "https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly",
    access_type: "offline",
    prompt: "consent",
  },
  exchange: (args: Params) =>
    postForm(GOOGLE_OAUTH_TOKEN, { ...args, grant_type: "authorization_code" }),
  refresh: (args: Params, token: Token) =>
    postForm(GOOGLE_OAUTH_TOKEN, {
      ...args,
      refresh_token: token.refresh_token!,
      grant_type: "refresh_token",
    }),
  async sync(token: string): Promise<SyncBatch> {
    const channelRes = await getJson(
      `${GOOGLE_API}channels`,
      { part: "contentDetails,snippet", mine: "true" },
      token,
    );
    const channel = channelRes.items?.[0];
    if (!channel) throw new Error("No YouTube channel found for this account.");

    const account = channel.snippet.title;
    const uploadsPlaylistId = channel.contentDetails?.relatedPlaylists?.uploads;
    if (!uploadsPlaylistId) {
      return { account, posts: [], warning: "" };
    }

    const uploads = await getJson(
      `${GOOGLE_API}playlistItems`,
      {
        part: "contentDetails",
        playlistId: uploadsPlaylistId,
        maxResults: "50",
      },
      token,
    );
    const videoIds = (uploads.items || [])
      .map((item: any) => item.contentDetails?.videoId)
      .filter(Boolean)
      .join(",");

    if (!videoIds) {
      return { account, posts: [], warning: "" };
    }

    const videos = await getJson(
      `${GOOGLE_API}videos`,
      { part: "snippet,contentDetails,statistics", id: videoIds },
      token,
    );

    let warning = "";
    let reportRows: any[] = [];
    try {
      const report = await getJson(
        "https://youtubeanalytics.googleapis.com/v2/reports",
        {
          ids: "channel==MINE",
          startDate: iso(Date.now() - day * 119),
          endDate: iso(),
          metrics:
            "views,subscribersGained,averageViewPercentage,estimatedMinutesWatched,shares",
          dimensions: "video",
          filters: `video==${videoIds}`,
          sort: "-views",
          maxResults: "50",
        },
        token,
      );
      reportRows = report.rows || [];
    } catch {
      warning =
        "YouTube Analytics report unavailable. Check Analytics API access and reconnect.";
    }

    const posts: SyncedPostInput[] = (videos.items || []).map((v: any) => {
      const row = reportRows.find((r) => r[0] === v.id);
      const duration = String(v.contentDetails?.duration || "");
      const seconds = duration.includes("H")
        ? Number.POSITIVE_INFINITY
        : 60 * Number(duration.match(/(\d+)M/)?.[1] || 0) +
          Number(duration.match(/(\d+)S/)?.[1] || 0);

      const fallbackViews =
        !reportRows.length && v.statistics?.viewCount != null
          ? Number(v.statistics.viewCount)
          : null;

      return {
        external_id: `yt_${v.id}`,
        title: v.snippet.title,
        topic: v.snippet.tags?.[0] || "Untagged",
        platform: "YouTube",
        format: seconds <= 180 ? "Short" : "Long-form video",
        date: String(v.snippet.publishedAt).slice(0, 10),
        url: `https://www.youtube.com/watch?v=${v.id}`,
        metrics: {
          views: row?.[1] ?? fallbackViews,
          subs: row?.[2] ?? null,
          retention: row?.[3] ?? null,
          minutes: row?.[4] ?? null,
          shares: row?.[5] ?? null,
          ctr: null,
        },
      };
    });

    const missingAnalyticsWarning =
      !warning && !reportRows.length
        ? "No 120-day Analytics rows returned yet; using lifetime views where available. CTR and subscriber deltas remain unavailable."
        : !warning
          ? "YouTube Analytics v2 video report does not supply per-video CTR; CTR is stored as unavailable."
          : warning;

    return {
      account,
      posts,
      warning: missingAnalyticsWarning,
    };
  },
  async popular(token: string, regionCode: string): Promise<Trend[]> {
    const region = regionCode.trim().slice(0, 2).toUpperCase() || "US";
    const categories = await getJson(
      `${GOOGLE_API}videoCategories`,
      { part: "snippet", regionCode: region },
      token,
    ).catch(() => ({ items: [] }));

    const categoryNames = new Map<string, string>(
      (categories.items || []).map((c: any) => [String(c.id), c.snippet.title]),
    );

    const popular = await getJson(
      `${GOOGLE_API}videos`,
      {
        part: "snippet",
        chart: "mostPopular",
        regionCode: region,
        maxResults: "10",
      },
      token,
    );

    const observedDate = iso();
    return (popular.items || []).map((v: any) => ({
      topic:
        v.snippet?.tags?.[0] ||
        categoryNames.get(String(v.snippet?.categoryId)) ||
        "Popular",
      title: v.snippet.title,
      platform: "YouTube" as const,
      region,
      date: observedDate,
      url: `https://www.youtube.com/watch?v=${v.id}`,
      source: "YouTube popular",
      audio: false,
    }));
  },
};

const graphBase = () =>
  `https://graph.instagram.com/${process.env.META_VERSION || "v25.0"}/`;

export const instagram = {
  authUrl: "https://api.instagram.com/oauth/authorize",
  authParams: {
    scope: "instagram_business_basic,instagram_business_manage_insights",
    response_type: "code",
  },
  async exchange(args: Params) {
    const shortLived = await postForm(
      "https://api.instagram.com/oauth/access_token",
      { ...args, grant_type: "authorization_code" },
    );
    return getJson(
      "https://graph.instagram.com/access_token",
      {
        grant_type: "ig_exchange_token",
        client_secret: args.client_secret,
        access_token: shortLived.access_token,
      },
      shortLived.access_token,
    );
  },
  refresh: (_args: Params, token: Token) =>
    getJson(
      "https://graph.instagram.com/refresh_access_token",
      { grant_type: "ig_refresh_token", access_token: token.access_token },
      token.access_token,
    ),
  async sync(token: string): Promise<SyncBatch> {
    const base = graphBase();
    const profile = await getJson(
      `${base}me`,
      { fields: "user_id,username" },
      token,
    );
    const media = await getJson(
      `${base}me/media`,
      {
        fields: "id,caption,media_product_type,media_type,timestamp,permalink",
        limit: "25",
      },
      token,
    );

    let partialError = false;
    const posts: SyncedPostInput[] = [];

    for (const item of media.data || []) {
      const isReel = item.media_product_type === "REELS";
      const metricList = isReel
        ? "views,reach,saved,shares,likes,comments,ig_reels_video_view_total_time"
        : "views,reach,saved,shares,likes,comments";

      const values: Record<string, number | null> = {};
      try {
        const insights = await getJson(
          `${base}${item.id}/insights`,
          { metric: metricList },
          token,
        );
        for (const metricRow of insights.data || []) {
          const val = metricRow.values?.[0]?.value;
          if (typeof val === "number") {
            values[metricRow.name] = val;
          }
        }
      } catch {
        partialError = true;
      }

      const format: Format = isReel
        ? "Reel"
        : item.media_type === "CAROUSEL_ALBUM"
          ? "Carousel"
          : "Reel";

      posts.push({
        external_id: `ig_${item.id}`,
        title: String(item.caption || item.id)
          .split("\n")[0]
          .slice(0, 80),
        topic:
          String(item.caption || "").match(/#([\p{L}\p{N}_]+)/u)?.[1] ||
          "Untagged",
        platform: "Instagram",
        format,
        date: String(item.timestamp).slice(0, 10),
        url: item.permalink ?? null,
        metrics: {
          views: values.views ?? null,
          reach: values.reach ?? null,
          // Never copy total reach into non-follower reach; Instagram media insights do not return it.
          discovery: null,
          saves: values.saved ?? null,
          shares: values.shares ?? null,
          likes: values.likes ?? null,
          comments: values.comments ?? null,
          followers: null,
          minutes:
            values.ig_reels_video_view_total_time != null
              ? Math.round(values.ig_reels_video_view_total_time / 60_000)
              : null,
        },
      });
    }

    const warning = [
      partialError
        ? "Some media items did not return insights."
        : "",
      "Instagram media insights do not expose non-follower reach or per-post follows; those metrics remain unavailable.",
    ]
      .filter(Boolean)
      .join(" ");

    return {
      account: profile.username || String(profile.user_id || "Instagram"),
      posts,
      warning,
    };
  },
};

export const providers = {
  YouTube: youtube,
  Instagram: instagram,
};

export function getProviderConfig(
  platform: Platform,
  fallbackOrigin?: string,
): ProviderConfig {
  const origin =
    process.env.APP_ORIGIN ||
    fallbackOrigin ||
    `http://127.0.0.1:${process.env.PORT || 4173}`;
  const redirect_uri = `${origin.replace(/\/$/, "")}/oauth/${platform}/callback`;

  if (platform === "YouTube") {
    return {
      client_id: process.env.GOOGLE_ID || "",
      client_secret: process.env.GOOGLE_SECRET || "",
      redirect_uri,
      token_url: GOOGLE_OAUTH_TOKEN,
    };
  }
  return {
    client_id: process.env.META_ID || "",
    client_secret: process.env.META_SECRET || "",
    redirect_uri,
    token_url: "https://api.instagram.com/oauth/access_token",
  };
}
