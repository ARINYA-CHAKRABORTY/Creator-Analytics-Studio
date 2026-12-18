import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../server/src/app";
import { createDb } from "../server/src/db/client";
import { runMigrations } from "../server/src/db/migrations";
import { seedDemoData } from "../server/src/db/seed";
import { iso } from "../src/shared";

class ApiClient {
  private cookie = "";
  constructor(private readonly baseUrl: string) {}

  async request<T = any>(
    path: string,
    init?: RequestInit,
  ): Promise<{ status: number; data: T }> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(this.cookie ? { Cookie: this.cookie } : {}),
        ...init?.headers,
      },
    });
    const setCookie = res.headers.get("set-cookie");
    if (setCookie) {
      const pair = setCookie.split(";")[0];
      if (pair.endsWith("=")) this.cookie = "";
      else this.cookie = pair;
    }
    const data = (await res.json().catch(() => ({}))) as T;
    return { status: res.status, data };
  }
}

async function setupTestServer() {
  const db = createDb({ dataDir: "memory://" });
  await runMigrations(db);
  await seedDemoData(db);
  const app = createApp(db);
  const server = await new Promise<import("node:http").Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    db,
    baseUrl,
    async teardown() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await db.close();
    },
  };
}

test("5. Full auth lifecycle: signup -> login -> goal -> recommendations -> experiment -> logout -> login persists data & hashes password", async () => {
  const env = await setupTestServer();
  try {
    const client = new ApiClient(env.baseUrl);

    // Unauthenticated API requests are rejected
    const unauth = await client.request("/api/workspace");
    assert.equal(unauth.status, 401);

    // Sign up
    const signup = await client.request("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({
        email: "creatorA@example.com",
        password: "strong-password-123",
        name: "Creator A",
      }),
    });
    assert.equal(signup.status, 201);
    assert.equal(signup.data.user.email, "creatora@example.com");

    // Verify password is stored hashed with bcrypt, never plain text
    const [userRow] = await env.db.query<{ password_hash: string }>(
      "SELECT password_hash FROM users WHERE email = $1",
      ["creatora@example.com"],
    );
    assert.ok(userRow.password_hash.startsWith("$2"));
    assert.notEqual(userRow.password_hash, "strong-password-123");

    // Log out, then log in again
    const logout1 = await client.request("/api/auth/logout", {
      method: "POST",
      body: "{}",
    });
    assert.equal(logout1.status, 200);
    assert.equal((await client.request("/api/workspace")).status, 401);

    const login = await client.request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "creatora@example.com",
        password: "strong-password-123",
      }),
    });
    assert.equal(login.status, 200);

    // Create a goal via parser + save
    const parsed = await client.request("/api/goals/parse", {
      method: "POST",
      body: JSON.stringify({
        text: "Reach 5,000 on Instagram by 2027-03-10. Two faceless Reels per week.",
      }),
    });
    assert.equal(parsed.status, 200);
    assert.equal(parsed.data.parsed.faceless, true);

    const savedGoal = await client.request("/api/goals", {
      method: "POST",
      body: JSON.stringify(parsed.data.parsed),
    });
    assert.equal(savedGoal.status, 201);
    assert.equal(savedGoal.data.recommendations.length, 3);

    // Fetch persisted recommendations
    const recs = await client.request("/api/recommendations");
    assert.equal(recs.status, 200);
    assert.equal(recs.data.recommendations.length, 3);
    const firstRec = recs.data.recommendations[0];
    assert.equal(firstRec.label, "Exploratory");

    // Save an experiment from the recommendation
    const exp = await client.request("/api/experiments", {
      method: "POST",
      body: JSON.stringify({
        recommendation_id: firstRec.id,
        title: firstRec.title,
        format: "Trial Reel",
        metric: firstRec.track,
        link: "https://instagram.com/reel/test-123/",
        outcome: "620 non-follower views",
        brief: firstRec.outline,
      }),
    });
    assert.equal(exp.status, 201);

    // Save a manual trend reference
    const trend = await client.request("/api/trends", {
      method: "POST",
      body: JSON.stringify({
        title: "Trending Python Reel Audio",
        url: "https://instagram.com/reels/audio/999/",
        topic: "Python basics",
        platform: "Instagram",
        region: "IN",
        date: iso(),
        source: "Manual",
        audio: true,
      }),
    });
    assert.equal(trend.status, 201);

    // Log out and log back in -> all data is still persisted in PostgreSQL
    await client.request("/api/auth/logout", { method: "POST", body: "{}" });
    await client.request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "creatora@example.com",
        password: "strong-password-123",
      }),
    });

    const workspaceAfter = await client.request("/api/workspace");
    assert.equal(workspaceAfter.status, 200);
    assert.equal(workspaceAfter.data.is_demo, false);
    assert.equal(workspaceAfter.data.goal.target, "5000");
    assert.equal(workspaceAfter.data.recommendations.length, 3);
    assert.equal(workspaceAfter.data.experiments.length, 1);
    assert.equal(
      workspaceAfter.data.experiments[0].outcome,
      "620 non-follower views",
    );
    assert.equal(workspaceAfter.data.trends.length, 1);
  } finally {
    await env.teardown();
  }
});

test("6. User A cannot read or modify User B's data, and demo user is flagged is_demo = true", async () => {
  const env = await setupTestServer();
  try {
    const userA = new ApiClient(env.baseUrl);
    const userB = new ApiClient(env.baseUrl);
    const demoClient = new ApiClient(env.baseUrl);

    await userA.request("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({
        email: "alice@example.com",
        password: "alice-password-123",
        name: "Alice",
      }),
    });
    await userB.request("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({
        email: "bob@example.com",
        password: "bob-password-123",
        name: "Bob",
      }),
    });

    // Alice saves a goal and an experiment
    await userA.request("/api/goals", {
      method: "POST",
      body: JSON.stringify({
        text: "Alice private goal",
        kind: "Reach new viewers",
        platform: "Instagram",
        audience: "Alice followers",
        capacity: 3,
        faceless: false,
        format: "Reel",
        target: "9000",
        deadline: "",
      }),
    });
    const aliceExp = await userA.request("/api/experiments", {
      method: "POST",
      body: JSON.stringify({
        title: "Alice Private Experiment",
        format: "Reel",
        metric: "Non-follower reach",
        link: "",
        outcome: "Secret outcome",
        brief: "Private brief",
      }),
    });
    assert.equal(aliceExp.status, 201);
    const aliceExpId = aliceExp.data.experiment.id;

    // Bob sees empty workspace and cannot see or mutate Alice's experiment
    const bobWorkspace = await userB.request("/api/workspace");
    assert.equal(bobWorkspace.status, 200);
    assert.equal(bobWorkspace.data.goal, null);
    assert.equal(bobWorkspace.data.experiments.length, 0);
    assert.equal(bobWorkspace.data.posts.length, 0);

    const bobMutateAlice = await userB.request(
      `/api/experiments/${aliceExpId}`,
      {
        method: "PATCH",
        body: JSON.stringify({
          format: "Short",
          link: "",
          outcome: "Tampered",
        }),
      },
    );
    assert.equal(bobMutateAlice.status, 404);

    // Demo login works and marks all demo data with is_demo = true
    const demoLogin = await demoClient.request("/api/auth/demo", {
      method: "POST",
      body: "{}",
    });
    assert.equal(demoLogin.status, 200);
    assert.equal(demoLogin.data.user.is_demo, true);

    const demoWorkspace = await demoClient.request("/api/workspace");
    assert.equal(demoWorkspace.status, 200);
    assert.equal(demoWorkspace.data.is_demo, true);
    assert.equal(demoWorkspace.data.posts.length, 224);
    assert.ok(demoWorkspace.data.posts.every((p: any) => p.is_demo === true));
    assert.ok(demoWorkspace.data.posts.some((p: any) => p.metrics.subs === null));
    assert.ok(demoWorkspace.data.recommendations.length === 3);

    // Bob cannot see or edit demo user's posts
    const demoPostId = demoWorkspace.data.posts[0].id;
    const bobEditDemoPost = await userB.request(
      `/api/posts/${demoPostId}/tags`,
      {
        method: "PATCH",
        body: JSON.stringify({ topic: "Hacked", format: "Reel" }),
      },
    );
    assert.equal(bobEditDemoPost.status, 404);
  } finally {
    await env.teardown();
  }
});
