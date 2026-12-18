import { goals, labels, type Goal, type Recommendation } from "../../../src/shared";
import type { ScoredCandidate } from "./engine";

const TOPIC_TEMPLATES: Record<string, [string, string, string]> = {
  "Python basics": [
    "3 Python shortcuts for beginners",
    "Replace a loop with one line.",
    "Show a loop, rewrite it as a comprehension, then unpack the syntax.",
  ],
  Automation: [
    "Automate a messy downloads folder",
    "What if your files sorted themselves?",
    "Preview the folder, group files by extension and run a dry test.",
  ],
  "Data analysis": [
    "Turn a CSV into a chart",
    "What story is hidden in this sheet?",
    "Load the CSV, group one column and plot the result.",
  ],
  Debugging: [
    "Read a traceback in reverse",
    "Start with the last line of the error.",
    "Trigger a typo, trace its line number and rerun the fix.",
  ],
  "Study tips": [
    "A 10-minute coding habit",
    "Only have ten minutes?",
    "Set a timer, solve one tiny problem and log a takeaway.",
  ],
};

/**
 * Template-based creative brief generator, separated from candidate scoring.
 */
export function writeBrief(
  candidate: ScoredCandidate,
  goal: Goal,
  rank?: number,
): Recommendation {
  const topic = candidate.topic;
  const [baseTitle, baseHook, baseOutline] = TOPIC_TEMPLATES[topic] ?? [
    `${topic} in three steps`,
    `Here's a faster way to start with ${topic}.`,
    "Show the result, break down three steps and repeat the hardest one.",
  ];

  const goalWhy = [
    "A quick payoff gives new viewers a reason to keep watching.",
    "End with a preview of the next lesson to invite subscriptions or follows.",
    "Reveal the final result after a guided walkthrough to encourage longer viewing.",
    "A reusable checklist gives people a reason to save or share.",
  ][goals.indexOf(goal.kind)];

  const title = [
    baseTitle,
    `Avoid this ${topic} mistake`,
    `My first week with ${topic}`,
    `${topic} checklist`,
  ][candidate.angle];

  const hook = [
    baseHook,
    "Can you spot the mistake?",
    "Here's what surprised me on day one.",
    "Check these steps before you start.",
  ][candidate.angle];

  const formatPrefix = candidate.needs_face
    ? "Speak to camera. "
    : candidate.format === "Carousel"
      ? "Use annotated slides. "
      : "Use a screen recording with captions. ";

  const angleInstruction =
    candidate.angle === 1
      ? "Show a failed attempt first. "
      : candidate.angle === 3
        ? "Number each step and end on a checklist. "
        : "";

  return {
    rank,
    topic: candidate.topic,
    format: candidate.format,
    platform: candidate.platform,
    angle: candidate.angle,
    needs_face: candidate.needs_face,
    language: candidate.language,
    score: candidate.score,
    performance_score: candidate.performance_score,
    goal_fit_score: candidate.goal_fit_score,
    trend_score: candidate.trend_score,
    feasibility_score: candidate.feasibility_score,
    label: candidate.label,
    n: candidate.n,
    note: candidate.note,
    metric: candidate.metric,
    track: labels[candidate.metric] ?? candidate.metric,
    fallback: candidate.fallback,
    title,
    hook,
    outline: formatPrefix + angleInstruction + baseOutline,
    why: `For ${goal.audience} · ${goalWhy}`,
    signal: candidate.signal,
    audio: candidate.audio,
  };
}
