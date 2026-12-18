import {
  goals,
  iso,
  type Format,
  type Goal,
  type GoalKind,
  type Platform,
  type Profile,
} from "../../../src/shared";

const WORD_COUNTS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
];

/**
 * Deterministically parse free-text creator goals into structured fields
 * using keyword rules, preserving the original text.
 */
export function parseGoal(
  text: string,
  profile?: Partial<Pick<Profile, "audience" | "capacity">>,
): Goal {
  const t = text.toLowerCase();
  const countMatch = t.match(
    /\b(\d+|one|two|three|four|five|six|seven)\b(?:\s+[a-z-]+){0,4}\s+(?:per week|a week|weekly)/,
  )?.[1];
  const dateMatch = t.match(
    /\d{4}-\d\d-\d\d|(?:\d{1,2} )?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* (?:\d{1,2},? )?20\d\d/i,
  )?.[0];
  const amountMatch = t
    .replace(dateMatch ?? "", "")
    .replace(
      /\d+\s*(?:faceless )?(?:reels?|shorts?|posts?|videos?|per week|a week)/g,
      "",
    )
    .match(/\b(\d[\d,]*\.?\d*)([km]?)\b/);

  const platform: Platform = /youtube/.test(t)
    ? "YouTube"
    : /instagram|reels?|followers/.test(t)
      ? "Instagram"
      : /shorts?|subs/.test(t)
        ? "YouTube"
        : "Instagram";

  const kind: GoalKind = /watch|retention/.test(t)
    ? goals[2]
    : /saves?|shares?/.test(t)
      ? goals[3]
      : /reach|discover|new viewers/.test(t)
        ? goals[0]
        : /subs|followers/.test(t)
          ? goals[1]
          : goals[0];

  const format: Format | "Any" = /trial reel/.test(t)
    ? "Trial Reel"
    : /reels?\b/.test(t)
      ? "Reel"
      : /shorts?\b/.test(t)
        ? "Short"
        : /long.form/.test(t)
          ? "Long-form video"
          : /carousel/.test(t)
            ? "Carousel"
            : "Any";

  const parsedCapacity = countMatch
    ? Number(countMatch) || WORD_COUNTS.indexOf(countMatch)
    : (profile?.capacity ?? 2);

  return {
    text,
    platform,
    kind,
    audience:
      text.match(
        /(?:among|for|targeting) ([^.,!\n]+?)(?= by |[.,!\n]|$)/i,
      )?.[1] ||
      profile?.audience ||
      "General audience",
    faceless: /faceless|no face|without (?:showing )?my face/.test(t),
    capacity: Math.max(1, Math.min(50, parsedCapacity || 2)),
    format,
    target: amountMatch
      ? String(
          Number(amountMatch[1].replaceAll(",", "")) *
            (amountMatch[2] === "k" ? 1000 : amountMatch[2] === "m" ? 1e6 : 1),
        )
      : "",
    deadline:
      dateMatch && !Number.isNaN(Date.parse(dateMatch))
        ? iso(Date.parse(`${dateMatch} UTC`) || Date.parse(dateMatch))
        : "",
  };
}
