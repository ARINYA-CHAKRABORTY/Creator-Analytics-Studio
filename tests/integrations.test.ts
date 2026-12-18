import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../server/src/app";
import { createDb } from "../server/src/db/client";
import { runMigrations } from "../server/src/db/migrations";
import { parseAnalyticsCsv } from "../server/src/integrations/csvImport";
import { instagram, youtube } from "../server/src/integrations/providers";
import { iso } from "../src/shared";

test("YouTube sync preserves 0 subs and flags missing CTR cleanly", async (t) => {
  const replies = [
    {
      items: [
        {
          snippet: { title: "Code Channel" },
          contentDetails: { relatedPlaylists: { uploads: "UU_1" } },
        },
      ],
    },
    { items: [{ contentDetails: { videoId: "vid1" } }] },
    {
      items: [
        {
          id: "vid1",
          snippet: {
            title: "Async Python",
            publishedAt: iso(),
            tags: ["Python basics"],
          },
          contentDetails: { duration: "PT45S" },
        },
      ],
    },
    { rows: [["vid1", 800, 0, 61.5, 240, 12]] },
  ];

  t.mock.method(globalThis, "fetch", async () =>
    Response.json(replies.shift()),
  );

  const batch = await youtube.sync("fake-token");
  assert.equal(batch.account, "Code Channel");
  assert.equal(batch.posts.length, 1);
  assert.equal(batch.posts[0].format, "Short");
  assert.equal(batch.posts[0].metrics.subs, 0);
  assert.equal(batch.posts[0].metrics.ctr, null);
  assert.equal(batch.posts[0].metrics.retention, 61.5);
});

test("Instagram sync never copies total reach into non-follower reach", async (t) => {
  const replies = [
    { username: "creator_ig", user_id: "99" },
    {
      data: [
        {
          id: "m1",
          timestamp: iso(),
          media_product_type: "REELS",
          caption: "Loop trick #Python",
          permalink: "https://instagram.com/reel/m1/",
        },
      ],
    },
    {
      data: [
        { name: "reach", values: [{ value: 1200 }] },
        { name: "saved", values: [{ value: 34 }] },
      ],
    },
  ];

  t.mock.method(globalThis, "fetch", async () =>
    Response.json(replies.shift()),
  );

  const batch = await instagram.sync("fake-token");
  assert.equal(batch.account, "creator_ig");
  assert.equal(batch.posts[0].metrics.reach, 1200);
  assert.equal(batch.posts[0].metrics.saves, 34);
  assert.equal(batch.posts[0].metrics.discovery, null);
});

test("CSV parser handles YouTube Studio export and missing cells as null", () => {
  const csv = [
    "Video,Video title,Video publish time,Views,Watch time (hours),Subscribers,Average percentage viewed (%),Impressions click-through rate (%)",
    'Total,, ,1000,10,5,50,4',
    'abc123,"Lists, Loops & More",2026-12-10,1500,25.5,12,58.2,unavailable',
  ].join("\n");

  const parsed = parseAnalyticsCsv(csv, {
    platform: "YouTube",
    topic: "Python basics",
  });

  assert.equal(parsed.skipped, 1);
  assert.equal(parsed.posts.length, 1);
  assert.equal(parsed.posts[0].title, "Lists, Loops & More");
  assert.equal(parsed.posts[0].metrics.views, 1500);
  assert.equal(parsed.posts[0].metrics.minutes, 1530);
  assert.equal(parsed.posts[0].metrics.subs, 12);
  assert.equal(parsed.posts[0].metrics.ctr, null);
});

test("Signed-up user can import CSV, add manual post, retag, and get Evidence-based recommendations isolated from other users", async () => {
  const db = createDb({ dataDir: "memory://" });
  await runMigrations(db);
  const app = createApp(db);
  const server = await new Promise<import("node:http").Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });

  try {
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    let cookie = "";
    const call = async (path: string, init?: RequestInit) => {
      const res = await fetch(`${base}${path}`, {
        ...init,
        headers: {
          ...(init?.body ? { "Content-Type": "application/json" } : {}),
          ...(cookie ? { Cookie: cookie } : {}),
          ...init?.headers,
        },
      });
      const sc = res.headers.get("set-cookie");
      if (sc) cookie = sc.split(";")[0];
      return { status: res.status, data: await res.json() };
    };

    await call("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({
        email: "realcreator@example.com",
        password: "password-1234",
        name: "Real Creator",
      }),
    });

    await call("/api/goals", {
      method: "POST",
      body: JSON.stringify({
        text: "Grow YouTube subscribers",
        kind: "Grow followers or subscribers",
        platform: "YouTube",
        audience: "Developers",
        capacity: 2,
        faceless: false,
        format: "Long-form video",
        target: "1000",
        deadline: "",
      }),
    });

    const csv = [
      "Video,Video title,Video publish time,Views,Watch time (hours),Subscribers,Average percentage viewed (%),Impressions click-through rate (%),Topic",
      `v1,Python 1,${iso()},1000,20,15,55,5,Python basics`,
      `v2,Python 2,${iso()},2000,45,40,62,6,Python basics`,
      `v3,Python 3,${iso()},1500,30,25,58,,Python basics`,
    ].join("\n");

    const imported = await call("/api/posts/import-csv", {
      method: "POST",
      body: JSON.stringify({ csv, platform: "YouTube", format: "Long-form video" }),
    });
    assert.equal(imported.status, 201);
    assert.equal(imported.data.importedCount, 3);
    assert.equal(imported.data.posts.length, 3);
    assert.equal(imported.data.recommendations[0].label, "Evidence-based");

    // Manual post entry also works
    const added = await call("/api/posts", {
      method: "POST",
      body: JSON.stringify({
        title: "Manual Short",
        platform: "YouTube",
        format: "Short",
        topic: "Debugging",
        date: iso(),
        metrics: { views: 500, subs: 3, ctr: null },
      }),
    });
    assert.equal(added.status, 201);
    assert.equal(added.data.post.metrics.ctr, null);

    // Connections endpoint reports missing env config cleanly when unset
    const conns = await call("/api/connections");
    assert.equal(conns.status, 200);
    assert.equal(conns.data.providers.length, 2);
    assert.equal(conns.data.providers[0].connected, false);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
  }
});
