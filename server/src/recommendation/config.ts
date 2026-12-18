import type { GoalKind, Platform } from "../../../src/shared";

export const SCORE_WEIGHTS = {
  performance: 0.4,
  goalFit: 0.25,
  trend: 0.2,
  feasibility: 0.15,
} as const;

export const ENGINE_CONFIG = {
  sampleSmoothingK: 3,
  recencyHalfLifeDays: 60,
  trendHalfLifeDays: 30,
  evidenceThreshold: 3,
  historyWindowDays: 120,
  topicFallbackDiscount: 0.75,
  formatFallbackDiscount: 0.5,
  duplicateTopicFormatPenalty: 0.28,
  duplicateTopicPenalty: 0.12,
  duplicateTopicAnglePenalty: 1.0,
} as const;

export const DEFAULT_TOPICS = [
  "Python basics",
  "Automation",
  "Data analysis",
  "Debugging",
  "Study tips",
] as const;

export const GOAL_METRIC_WEIGHTS: Record<
  Platform,
  Record<GoalKind, Record<string, number>>
> = {
  Instagram: {
    "Reach new viewers": { discovery: 0.7, shares: 0.2, views: 0.1 },
    "Grow followers or subscribers": { followers: 0.7, reach: 0.2, shares: 0.1 },
    "Increase watch time": { retention: 0.6, minutes: 0.4 },
    "Increase saves or shares": { engagement: 1 },
  },
  YouTube: {
    "Reach new viewers": { views: 0.7, shares: 0.2, ctr: 0.1 },
    "Grow followers or subscribers": { rate: 0.7, retention: 0.2, ctr: 0.1 },
    "Increase watch time": { retention: 0.6, minutes: 0.4 },
    "Increase saves or shares": { shares: 1 },
  },
};

export function getGoalMetricWeights(
  kind: GoalKind,
  platform: Platform,
): Record<string, number> {
  return GOAL_METRIC_WEIGHTS[platform][kind];
}
