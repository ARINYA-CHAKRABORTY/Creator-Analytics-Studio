import type { Goal, Post, Profile, Recommendation, Trend } from "../../../src/shared";
import { scoreCandidates } from "./engine";
import { writeBrief } from "./writer";

export {
  SCORE_WEIGHTS,
  ENGINE_CONFIG,
  DEFAULT_TOPICS,
  GOAL_METRIC_WEIGHTS,
  getGoalMetricWeights,
} from "./config";
export { parseGoal } from "./goalParser";
export { scoreCandidates, type ScoredCandidate } from "./engine";
export { writeBrief } from "./writer";

/**
 * Run the full recommendation pipeline: score candidates and attach template briefs.
 */
export function recommendWithBriefs(
  input: {
    profile: Profile;
    goal: Goal;
    posts: Post[];
    trends: Trend[];
  },
  now = Date.now(),
): Recommendation[] {
  const topCandidates = scoreCandidates(input, now);
  return topCandidates.map((candidate, index) =>
    writeBrief(candidate, input.goal, index + 1),
  );
}
