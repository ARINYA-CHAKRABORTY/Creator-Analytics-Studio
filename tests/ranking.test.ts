import { test } from "node:test";
import assert from "node:assert/strict";
import {
  day,
  display,
  formats,
  iso,
  type Post,
  type Profile,
  type Trend,
} from "../src/shared";
import {
  parseGoal,
  recommendWithBriefs,
  scoreCandidates,
} from "../server/src/recommendation";

const demoProfile: Profile = {
  name: "Alex Morgan",
  niche: "Python programming",
  audience: "Beginner Python students",
  language: "English",
  region: "IN",
  formats: [...formats],
  capacity: 2,
};

function makeDemoPosts(): Post[] {
  const topics = [
    "Python basics",
    "Automation",
    "Data analysis",
    "Debugging",
    "Study tips",
  ];
  const posts: Post[] = [];
  let id = 1;
  for (let i = 0; i < 40; i++) {
    for (const yt of [false, true]) {
      const base = Math.round(
        (3200 +
          ((i * i * 1733 + 2117 * i) % 4000) +
          2600 * Math.cos(i * 1.17) +
          (i % 5 === 0 ? 4500 : 0)) *
          (i < 20 ? 1.3 : 1),
      );
      posts.push({
        id: id++,
        title: `Post ${i} ${yt ? "YT" : "IG"}`,
        date: iso(Date.now() - day * i),
        platform: yt ? "YouTube" : "Instagram",
        format: yt
          ? i % 3
            ? "Long-form video"
            : "Short"
          : i % 4 === 2
            ? "Carousel"
            : "Reel",
        topic: topics[i % 5],
        metrics: {
          views: Math.round(base * (1.5 + (i % 4) / 3)),
          shares: Math.round(base / (65 + ((i * 43) % 55))),
          likes: Math.round(base / 13),
          comments: 20 + (i % 36),
          retention: 43 + (i % 30),
          minutes: Math.round(base * (yt ? 3 : 0.6)),
          ...(yt
            ? {
                subs: i === 2 ? null : Math.round(base / (i % 5 === 1 ? 65 : 300)),
                ctr: 3 + (i % 7),
              }
            : {
                discovery: i === 3 ? null : base,
                reach: Math.round(1.3 * base),
                saves: Math.round(base / (30 + ((i * 23) % 31))),
                followers: Math.round(base / 170),
              }),
        },
      });
    }
  }
  return posts;
}

const demoTrends: Trend[] = [
  {
    topic: "Python basics",
    title: "Python shortcuts",
    platform: "Instagram",
    region: "IN",
    date: iso(Date.now() - day),
    url: "https://example.com/trend-ig",
    source: "Demo signal",
    audio: false,
  },
  {
    topic: "Automation",
    title: "Workflow tutorials",
    platform: "YouTube",
    region: "IN",
    date: iso(Date.now() - 2 * day),
    url: "https://example.com/trend-yt",
    source: "Demo signal",
    audio: false,
  },
];

test("1. Goal changed from Instagram reach to YouTube subscribers changes top 3 order and success metrics", () => {
  const posts = makeDemoPosts();
  const igGoal = parseGoal("I want more Instagram reach among beginner Python students.", demoProfile);
  const ytGoal = parseGoal("Grow YouTube subscribers among beginner Python students.", demoProfile);

  const igPicks = recommendWithBriefs({
    profile: demoProfile,
    goal: igGoal,
    posts,
    trends: demoTrends,
  });
  const ytPicks = recommendWithBriefs({
    profile: demoProfile,
    goal: ytGoal,
    posts,
    trends: demoTrends,
  });

  assert.equal(igPicks.length, 3);
  assert.equal(ytPicks.length, 3);
  assert.notDeepEqual(
    igPicks.map((x) => `${x.platform}:${x.topic}:${x.format}`),
    ytPicks.map((x) => `${x.platform}:${x.topic}:${x.format}`),
  );
  assert.equal(igPicks[0].metric, "discovery");
  assert.equal(ytPicks[0].metric, "rate");
  assert.notEqual(igPicks[0].track, ytPicks[0].track);
});

test("2. Faceless goal removes all ideas with needs_face = true", () => {
  const posts = makeDemoPosts();
  const facelessGoal = parseGoal(
    "Instagram reach among beginners. Two faceless Reels per week.",
    demoProfile,
  );
  assert.equal(facelessGoal.faceless, true);

  const picks = recommendWithBriefs({
    profile: demoProfile,
    goal: facelessGoal,
    posts,
    trends: demoTrends,
  });

  assert.ok(picks.length > 0);
  assert.ok(picks.every((pick) => pick.needs_face === false));
});

test("3. Idea backed by fewer than 3 posts is labelled Exploratory", () => {
  const posts = makeDemoPosts().slice(0, 2); // Only 1 IG and 1 YT post
  const goal = parseGoal("Instagram reach", demoProfile);
  const picks = recommendWithBriefs({
    profile: demoProfile,
    goal,
    posts,
    trends: [],
  });

  assert.ok(picks.length > 0);
  assert.ok(picks.every((pick) => pick.label === "Exploratory"));
});

test("4. Missing metric is shown as unavailable and weights are rescaled", () => {
  assert.equal(display(null, "views"), "unavailable");
  assert.equal(display(undefined, "ctr"), "unavailable");

  const goal = parseGoal("Instagram reach", demoProfile);
  // Two posts in the same topic+format: post 1 has NULL discovery (non-follower reach),
  // post 2 has 2x shares and views as post 1 -> rescaled weights must still score post 1 vs post 2 cleanly.
  const posts: Post[] = [
    {
      id: 1,
      title: "Baseline post",
      platform: "Instagram",
      format: "Reel",
      topic: "Python basics",
      date: iso(Date.now() - day),
      metrics: { discovery: 1000, shares: 20, views: 2000 },
    },
    {
      id: 2,
      title: "Missing discovery post",
      platform: "Instagram",
      format: "Reel",
      topic: "Python basics",
      date: iso(Date.now() - day),
      metrics: { discovery: null, shares: 40, views: 4000 },
    },
    {
      id: 3,
      title: "Third post",
      platform: "Instagram",
      format: "Reel",
      topic: "Python basics",
      date: iso(Date.now() - day),
      metrics: { discovery: 1000, shares: 20, views: 2000 },
    },
  ];

  const scored = scoreCandidates({
    profile: demoProfile,
    goal,
    posts,
    trends: [],
  });

  const pythonReel = scored.find(
    (c) => c.topic === "Python basics" && c.format === "Reel",
  );
  assert.ok(pythonReel);
  assert.equal(pythonReel.n, 3);
  assert.equal(pythonReel.label, "Evidence-based");
  assert.equal(pythonReel.fallback, true);
  assert.ok(pythonReel.score > 0 && pythonReel.score <= 1);
  // Because post 2 had NULL discovery but 2x shares & views (rescaled 0.2/0.3 & 0.1/0.3 -> lift = 2.0),
  // average lift across the 3 posts is (1 + 2 + 1) / 3 = 1.33x (> 1.0).
  assert.match(pythonReel.note, /1\.33×/);
});
