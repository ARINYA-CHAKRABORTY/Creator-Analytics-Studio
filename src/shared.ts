export const platforms = ["Instagram", "YouTube"] as const;
export const formats = [
  "Reel",
  "Trial Reel",
  "Carousel",
  "Short",
  "Long-form video",
] as const;
export const goals = [
  "Reach new viewers",
  "Grow followers or subscribers",
  "Increase watch time",
  "Increase saves or shares",
] as const;

export type Platform = (typeof platforms)[number];
export type Format = (typeof formats)[number];
export type GoalKind = (typeof goals)[number];

export const platformOf = (f: Format): Platform =>
  formats.indexOf(f) < 3 ? "Instagram" : "YouTube";

export const day = 86_400_000;
export const iso = (time = Date.now()) => new Date(time).toISOString().slice(0, 10);

export interface User {
  id: number;
  email: string;
  name: string;
  is_demo: boolean;
}

export interface Profile {
  name: string;
  niche: string;
  audience: string;
  language: string;
  region: string;
  formats: Format[];
  capacity: number;
  is_demo?: boolean;
}

export interface Goal {
  id?: number;
  text: string;
  kind: GoalKind;
  platform: Platform;
  audience: string;
  capacity: number;
  faceless: boolean;
  format: Format | "Any";
  target: string;
  deadline: string;
  is_demo?: boolean;
}

export interface Post {
  id: number;
  title: string;
  platform: Platform;
  format: Format;
  topic: string;
  date: string;
  url?: string | null;
  is_demo?: boolean;
  metrics: Record<string, number | null>;
}

export interface Trend {
  id?: number;
  topic: string;
  platform: Platform;
  region: string;
  date: string;
  url: string;
  title: string;
  audio: boolean;
  source?: string;
  is_demo?: boolean;
}

export interface Recommendation {
  id?: number;
  goal_id?: number;
  rank?: number;
  topic: string;
  format: Format;
  platform: Platform;
  angle: number;
  needs_face: boolean;
  language: string;
  score: number;
  performance_score: number;
  goal_fit_score: number;
  trend_score: number;
  feasibility_score: number;
  label: "Evidence-based" | "Exploratory";
  n: number;
  note: string;
  metric: string;
  track: string;
  fallback: boolean;
  title: string;
  hook: string;
  outline: string;
  why: string;
  signal?: Trend;
  audio?: Trend;
  is_demo?: boolean;
}

export interface Experiment {
  id?: number;
  recommendation_id?: number | null;
  title: string;
  format: Format;
  metric: string;
  link: string;
  outcome: string;
  brief: string;
  is_demo?: boolean;
  created_at?: string;
}

export interface WorkspacePayload {
  user: User;
  is_demo: boolean;
  profile: Profile | null;
  goal: Goal | null;
  posts: Post[];
  trends: Trend[];
  recommendations: Recommendation[];
  experiments: Experiment[];
}

export const labels: Record<string, string> = {
  discovery: "Non-follower reach",
  reach: "Accounts reached",
  views: "Views",
  shares: "Shares",
  saves: "Saves",
  subs: "Subscribers gained",
  followers: "Follows",
  rate: "Subs per 1K views",
  retention: "Average % viewed",
  ctr: "Click-through rate",
  minutes: "Watch minutes",
  engagement: "Save + share rate",
  likes: "Likes",
  comments: "Comments",
};

export function metric(post: Post, key: string): number | null {
  const m = post.metrics;
  if (key === "rate") {
    return m.views && m.subs != null ? (1000 * m.subs) / m.views : null;
  }
  if (key === "engagement") {
    return m.reach && m.saves != null && m.shares != null
      ? (100 * (m.saves + m.shares)) / m.reach
      : null;
  }
  return m[key] ?? null;
}

export function weights(
  g: Pick<Goal, "kind" | "platform">,
  p: Platform = g.platform,
): Record<string, number> {
  const ig = p === "Instagram";
  switch (g.kind) {
    case goals[0]:
      return ig
        ? { discovery: 0.7, shares: 0.2, views: 0.1 }
        : { views: 0.7, shares: 0.2, ctr: 0.1 };
    case goals[1]:
      return ig
        ? { followers: 0.7, reach: 0.2, shares: 0.1 }
        : { rate: 0.7, retention: 0.2, ctr: 0.1 };
    case goals[2]:
      return { retention: 0.6, minutes: 0.4 };
    case goals[3]:
      return ig ? { engagement: 1 } : { shares: 1 };
  }
}

export const display = (n: number | null | undefined, k: string): string =>
  n == null
    ? "unavailable"
    : n.toLocaleString("en-US", { maximumFractionDigits: 2 }) +
      (["ctr", "retention", "engagement"].includes(k) ? "%" : "");
