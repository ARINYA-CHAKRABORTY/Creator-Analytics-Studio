import {
  day,
  goals,
  metric,
  platformOf,
  type Format,
  type Goal,
  type Platform,
  type Post,
  type Profile,
  type Trend,
} from "../../../src/shared";
import {
  DEFAULT_TOPICS,
  ENGINE_CONFIG,
  SCORE_WEIGHTS,
  getGoalMetricWeights,
} from "./config";

export interface ScoredCandidate {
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
  n: number;
  label: "Evidence-based" | "Exploratory";
  metric: string;
  fallback: boolean;
  signal?: Trend;
  audio?: Trend;
  note: string;
}

const median = (values: number[]): number => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return (
    (sorted[Math.floor(sorted.length / 2)] +
      sorted[Math.floor((sorted.length - 1) / 2)]) /
    2
  );
};

function computeSlicePerformance(
  rows: Post[],
  baseline: Post[],
  metricKeys: [string, number][],
  ageDays: (dateStr: string) => number,
) {
  const baselineMedians = metricKeys.map(([key]) =>
    median(
      baseline
        .map((post) => metric(post, key))
        .filter((val): val is number => val != null),
    ),
  );

  let weightedLiftSum = 0;
  let decaySum = 0;
  let count = 0;
  let droppedMetric = false;

  for (const post of rows) {
    let numerator = 0;
    let availableWeight = 0;

    metricKeys.forEach(([key, weight], idx) => {
      const value = metric(post, key);
      const base = baselineMedians[idx];
      if (value != null && base > 0) {
        // Rescale remaining weights dynamically when any metric is NULL/missing.
        numerator += (weight * value) / base;
        availableWeight += weight;
      } else {
        droppedMetric = true;
      }
    });

    if (availableWeight <= 0) continue;

    const recencyDecay =
      0.5 ** (ageDays(post.date) / ENGINE_CONFIG.recencyHalfLifeDays);
    const normalizedLift = numerator / availableWeight;
    weightedLiftSum += normalizedLift * recencyDecay;
    decaySum += recencyDecay;
    count++;
  }

  return {
    n: count,
    lift: decaySum > 0 ? weightedLiftSum / decaySum : 1,
    fallback: droppedMetric,
  };
}

function sourceReliability(source?: string): number {
  if (!source) return 0.8;
  const normalized = source.toLowerCase();
  if (normalized.includes("manual")) return 0.9;
  return 1.0;
}

/**
 * Deterministic recommendation scoring engine.
 * Ranks topic x format x angle candidates using creator history, goal fit, trends, and feasibility.
 */
export function scoreCandidates(
  input: {
    profile: Profile;
    goal: Goal;
    posts: Post[];
    trends: Trend[];
  },
  now = Date.now(),
): ScoredCandidate[] {
  const { profile, goal, posts, trends } = input;
  const ageDays = (dateStr: string) =>
    Math.max(0, (now - Date.parse(dateStr)) / day);

  const history = posts.filter(
    (post) =>
      post.platform === goal.platform &&
      ageDays(post.date) < ENGINE_CONFIG.historyWindowDays,
  );
  const metricKeys = Object.entries(
    getGoalMetricWeights(goal.kind, goal.platform),
  );

  const nicheTopics = profile.niche.toLowerCase().includes("python")
    ? [...DEFAULT_TOPICS]
    : [profile.niche, ...DEFAULT_TOPICS.slice(0, 2)];

  const topicPool = [
    ...new Set([
      ...nicheTopics.filter(Boolean),
      ...trends
        .filter(
          (trend) =>
            trend.platform === goal.platform &&
            (!trend.source ||
              trend.source === "Demo signal" ||
              trend.source.toLowerCase().includes("manual") ||
              trend.topic.toLowerCase().includes(profile.niche.toLowerCase())),
        )
        .map((trend) => trend.topic),
      ...history
        .map((post) => post.topic)
        .filter((topic) => topic && topic !== "Untagged"),
    ]),
  ];

  const candidates = profile.formats.flatMap((format) =>
    topicPool.flatMap((topic) =>
      [0, 1, 2, 3].map((angle) => ({
        topic,
        format,
        angle,
        needs_face: angle === 2,
        language: angle === 2 ? "English" : profile.language,
        minimumCapacity: angle === 2 ? 2 : 1,
        effort:
          format === "Long-form video" ? 2 : format === "Carousel" ? 1.5 : 1,
      })),
    ),
  );

  const effectiveCapacity = Math.max(
    1,
    Math.min(goal.capacity, profile.capacity),
  );

  const ranked: ScoredCandidate[] = candidates
    .filter(
      (candidate) =>
        platformOf(candidate.format) === goal.platform &&
        (!goal.faceless || !candidate.needs_face) &&
        (goal.format === "Any" || goal.format === candidate.format) &&
        candidate.language.toLowerCase() === profile.language.toLowerCase() &&
        candidate.minimumCapacity <= effectiveCapacity,
    )
    .map((candidate) => {
      const sameFormat = history.filter(
        (post) => post.format === candidate.format,
      );
      const exact = computeSlicePerformance(
        sameFormat.filter((post) => post.topic === candidate.topic),
        sameFormat,
        metricKeys,
        ageDays,
      );

      let chosen = exact;
      let scope = "topic and format";
      let discount = 1;

      if (exact.n < ENGINE_CONFIG.evidenceThreshold) {
        chosen = computeSlicePerformance(
          history.filter((post) => post.topic === candidate.topic),
          history,
          metricKeys,
          ageDays,
        );
        scope = "topic";
        discount = ENGINE_CONFIG.topicFallbackDiscount;

        if (chosen.n < ENGINE_CONFIG.evidenceThreshold && sameFormat.length) {
          chosen = computeSlicePerformance(
            sameFormat,
            sameFormat,
            metricKeys,
            ageDays,
          );
          scope = "format";
          discount = ENGINE_CONFIG.formatFallbackDiscount;
        }
      }

      // Small-sample smoothing: (n * avg_lift + k * 1) / (n + k) with optional fallback discount
      const smoothedLift =
        (chosen.n * (1 + discount * (chosen.lift - 1)) +
          ENGINE_CONFIG.sampleSmoothingK * 1) /
        (chosen.n + ENGINE_CONFIG.sampleSmoothingK);
      const performanceScore = smoothedLift / (1 + smoothedLift);

      const matchedTrends = trends
        .filter(
          (trend) =>
            (!trend.audio || /Reel/.test(candidate.format)) &&
            trend.platform === goal.platform &&
            trend.topic.toLowerCase() === candidate.topic.toLowerCase() &&
            Date.parse(trend.date) <= now,
        )
        .map((trend) => ({
          trend,
          value:
            sourceReliability(trend.source) *
            0.5 ** (ageDays(trend.date) / ENGINE_CONFIG.trendHalfLifeDays) *
            (trend.region.toLowerCase() === profile.region.toLowerCase()
              ? 1
              : 0.5),
        }))
        .sort((a, b) => b.value - a.value);

      const bestTrend = matchedTrends[0];
      const audioTrend = /Reel/.test(candidate.format)
        ? matchedTrends.find((item) => item.trend.audio)?.trend
        : undefined;

      const preferredGoalIdx = ["Reel", "Short", "Trial Reel"].includes(
        candidate.format,
      )
        ? 0
        : candidate.format === "Carousel"
          ? 3
          : 2;
      const goalFitScore =
        preferredGoalIdx === goals.indexOf(goal.kind) ||
        (goal.kind === goals[1] && candidate.format === "Long-form video")
          ? 1
          : 0.94;

      const trendScore = Math.min(1, bestTrend?.value ?? 0);
      const feasibilityScore = Math.min(
        1,
        effectiveCapacity / 2 / candidate.effort,
      );

      const totalScore = Math.max(
        0,
        Math.min(
          1,
          SCORE_WEIGHTS.performance * performanceScore +
            SCORE_WEIGHTS.goalFit * goalFitScore +
            SCORE_WEIGHTS.trend * trendScore +
            SCORE_WEIGHTS.feasibility * feasibilityScore,
        ),
      );

      const primaryAvailableMetric = metricKeys.find(([key]) =>
        (sameFormat.length ? sameFormat : history).some(
          (post) => metric(post, key) != null,
        ),
      );
      const selectedMetric = primaryAvailableMetric?.[0] ?? metricKeys[0][0];

      const label =
        exact.n >= ENGINE_CONFIG.evidenceThreshold
          ? "Evidence-based"
          : "Exploratory";

      const note =
        (exact.n < ENGINE_CONFIG.evidenceThreshold
          ? `Only ${exact.n} matching posts. `
          : "") +
        (chosen.n > 0
          ? `${chosen.n} posts by ${scope} · ${chosen.lift.toFixed(2)}× your median (${ENGINE_CONFIG.historyWindowDays} days)`
          : "Not enough of your own data");

      return {
        topic: candidate.topic,
        format: candidate.format,
        platform: goal.platform,
        angle: candidate.angle,
        needs_face: candidate.needs_face,
        language: candidate.language,
        score: totalScore,
        performance_score: performanceScore,
        goal_fit_score: goalFitScore,
        trend_score: trendScore,
        feasibility_score: feasibilityScore,
        n: exact.n,
        label,
        metric: selectedMetric,
        fallback:
          !!primaryAvailableMetric &&
          (chosen.fallback || primaryAvailableMetric[0] !== metricKeys[0][0]),
        signal: bestTrend?.trend,
        audio: audioTrend,
        note,
      };
    });

  // Diversify top 3 by penalizing duplicate topic+format, duplicate topic, and duplicate angle
  const selected: ScoredCandidate[] = [];
  const adjustedScore = (candidate: ScoredCandidate) =>
    candidate.score -
    (selected.some(
      (pick) =>
        pick.topic === candidate.topic && pick.angle === candidate.angle,
    )
      ? ENGINE_CONFIG.duplicateTopicAnglePenalty
      : 0) -
    selected.reduce(
      (penalty, pick) =>
        penalty +
        (pick.topic === candidate.topic
          ? pick.format === candidate.format
            ? ENGINE_CONFIG.duplicateTopicFormatPenalty
            : ENGINE_CONFIG.duplicateTopicPenalty
          : 0),
      0,
    );

  const remaining = [...ranked];
  while (remaining.length && selected.length < 3) {
    remaining.sort((a, b) => adjustedScore(b) - adjustedScore(a));
    selected.push(remaining.shift()!);
  }

  return selected;
}
