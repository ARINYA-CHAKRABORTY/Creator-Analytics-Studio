import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  Target,
  Sparkles,
  FlaskConical,
  TrendingUp,
  UserRound,
  Link2,
  ChevronsUpDown,
  ChevronRight,
  ArrowRight,
  Plus,
  AudioLines,
  Menu,
  Bookmark,
  LogOut,
} from "lucide-react";
import "@fontsource-variable/manrope";
import "./style.css";
import {
  type Experiment,
  type Format,
  type Goal,
  type GoalKind,
  type Platform,
  type Profile,
  type Trend,
  type User,
  type WorkspacePayload,
  formats,
  goals,
  iso,
  labels,
  platformOf,
  platforms,
  weights,
} from "./shared";
import { Dashboard, Brand } from "./Dashboard";
import { Connections } from "./Connections";

const nav = [
  "Dashboard",
  "Goals",
  "Recommendations",
  "Experiments",
  "Trend library",
  "Creator profile",
  "Connections",
];

const icons = [
  LayoutDashboard,
  Target,
  Sparkles,
  FlaskConical,
  TrendingUp,
  UserRound,
  Link2,
];

const options = (items: readonly string[]) =>
  items.map((x) => <option key={x}>{x}</option>);

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }
  return data as T;
}

function Field({
  name,
  label,
  value,
  type = "text",
  items,
  optional = false,
}: {
  name: string;
  label: string;
  value?: string | number;
  type?: string;
  items?: readonly string[];
  optional?: boolean;
}) {
  return (
    <label>
      {label}
      {items ? (
        <select defaultValue={value} name={name}>
          {options(items)}
        </select>
      ) : (
        <input
          name={name}
          defaultValue={value}
          required={!optional}
          type={type}
          min={type === "number" ? 0 : undefined}
          step="any"
        />
      )}
    </label>
  );
}

function Form({
  children,
  onSubmit,
}: {
  children: React.ReactNode;
  onSubmit: (v: Record<string, any>, d: FormData) => void;
}) {
  return (
    <form
      className="panel form"
      onSubmit={(e) => {
        e.preventDefault();
        const d = new FormData(e.currentTarget);
        onSubmit(Object.fromEntries(d), d);
      }}
    >
      {children}
    </form>
  );
}

function AuthScreen({
  onAuthenticated,
}: {
  onAuthenticated: (user: User) => void;
}) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const endpoint =
        mode === "signup" ? "/api/auth/signup" : "/api/auth/login";
      const body =
        mode === "signup" ? { email, password, name } : { email, password };
      const { user } = await apiJson<{ user: User }>(endpoint, {
        method: "POST",
        body: JSON.stringify(body),
      });
      onAuthenticated(user);
    } catch (err: any) {
      setError(err.message || "Authentication failed.");
    } finally {
      setBusy(false);
    }
  }

  async function loginDemo() {
    setError("");
    setBusy(true);
    try {
      const { user } = await apiJson<{ user: User }>("/api/auth/demo", {
        method: "POST",
        body: "{}",
      });
      onAuthenticated(user);
    } catch (err: any) {
      setError(err.message || "Could not sign into demo account.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="panel auth-card">
        <div className="logo" style={{ margin: 0 }}>
          <i>
            <b />
            <b />
            <b />
          </i>
          Pulsekit
        </div>
        <p className="caption">
          Multi-Platform Creator Analytics and Trend-Based Content
          Recommendations
        </p>

        <div className="row">
          <button
            type="button"
            className={mode === "login" ? "selected" : ""}
            onClick={() => {
              setMode("login");
              setError("");
            }}
          >
            Log in
          </button>
          <button
            type="button"
            className={mode === "signup" ? "selected" : ""}
            onClick={() => {
              setMode("signup");
              setError("");
            }}
          >
            Sign up
          </button>
        </div>

        <form className="stack" onSubmit={submit}>
          {mode === "signup" && (
            <label>
              Name
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Alex Morgan"
              />
            </label>
          )}
          <label>
            Email
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="creator@example.com"
            />
          </label>
          <label>
            Password
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
            />
          </label>
          {error && (
            <div role="alert" style={{ color: "#b42318", fontSize: 13 }}>
              {error}
            </div>
          )}
          <button className="primary" disabled={busy}>
            {mode === "signup" ? "Create account" : "Log in"}
          </button>
        </form>

        <hr style={{ width: "100%", borderColor: "var(--line)" }} />

        <button type="button" disabled={busy} onClick={loginDemo}>
          Try demo account
        </button>
      </div>
    </div>
  );
}

function GoalsView({
  goal,
  profile,
  onSaveGoal,
}: {
  goal: Goal | null;
  profile: Profile | null;
  onSaveGoal: (goal: Goal) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<Goal>(
    goal ?? {
      text: "",
      kind: goals[0],
      platform: "Instagram",
      audience: profile?.audience ?? "New viewers",
      capacity: profile?.capacity ?? 2,
      faceless: false,
      format: "Any",
      target: "",
      deadline: "",
    },
  );

  const update = (patch: Partial<Goal>) => setDraft({ ...draft, ...patch });

  async function interpret(text: string) {
    try {
      const { parsed } = await apiJson<{ parsed: Goal }>("/api/goals/parse", {
        method: "POST",
        body: JSON.stringify({ text }),
      });
      setDraft(parsed);
    } catch {
      // Keep current draft if parse fails
    }
  }

  return (
    <div className="stack">
      <section className="panel stack">
        <h2>Choose a preset</h2>
        <div className="row wrap">
          {goals.map((kind, i) => (
            <button
              type="button"
              key={kind}
              className={draft.kind === kind ? "selected" : ""}
              onClick={() =>
                update({
                  kind,
                  format: "Any",
                  platform: i === 1 || i === 2 ? "YouTube" : "Instagram",
                  text: "",
                  target: "",
                  deadline: "",
                })
              }
            >
              {kind}
            </button>
          ))}
        </div>
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          Or describe your goal
          <textarea
            value={draft.text}
            onChange={(e) => update({ text: e.target.value })}
            placeholder="e.g. I want more Instagram reach among beginner Python students. I can post two faceless Reels per week."
          />
        </label>
        <button type="button" onClick={() => interpret(draft.text)}>
          Interpret goal <ArrowRight />
        </button>
      </section>

      <Form onSubmit={() => onSaveGoal(draft)}>
        <h2>Review your goal</h2>
        <div className="wide">
          Primary metric · {labels[Object.keys(weights(draft))[0]]}{" "}
          {draft.platform === "YouTube" &&
            draft.kind === goals[3] &&
            "(shares only)"}
        </div>
        <label>
          Platform
          <select
            value={draft.platform}
            onChange={(e) =>
              update({ platform: e.target.value as Platform, format: "Any" })
            }
          >
            {options(platforms)}
          </select>
        </label>
        <label>
          Success goal
          <select
            value={draft.kind}
            onChange={(e) => update({ kind: e.target.value as GoalKind })}
          >
            {options(goals)}
          </select>
        </label>
        <label>
          Target audience
          <input
            required
            value={draft.audience}
            onChange={(e) => update({ audience: e.target.value })}
          />
        </label>
        <label>
          Format
          <select
            value={draft.format}
            onChange={(e) =>
              update({ format: e.target.value as Format | "Any" })
            }
          >
            {options([
              "Any",
              ...formats.filter((f) => platformOf(f) === draft.platform),
            ])}
          </select>
        </label>
        <label>
          Posts per week
          <input
            type="number"
            required
            min="1"
            max="50"
            value={draft.capacity || ""}
            onChange={(e) => update({ capacity: +e.target.value })}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={draft.faceless}
            onChange={(e) => update({ faceless: e.target.checked })}
          />
          Faceless only
        </label>
        <label>
          Target amount · {labels[Object.keys(weights(draft))[0]]}
          <input
            type="number"
            min="0"
            step="any"
            value={draft.target}
            onChange={(e) => update({ target: e.target.value })}
          />
        </label>
        <label>
          Deadline
          <input
            type="date"
            value={draft.deadline}
            onChange={(e) => update({ deadline: e.target.value })}
          />
        </label>
        {profile &&
          !profile.formats.some(
            (f) =>
              platformOf(f) === draft.platform &&
              (draft.format === "Any" || f === draft.format),
          ) && (
            <div className="wide">
              No preferred format in your Creator profile matches this goal.
            </div>
          )}
        <button className="primary">Save goal</button>
      </Form>
    </div>
  );
}

function ProfileForm({
  profile,
  defaultName,
  onSaveProfile,
}: {
  profile: Profile | null;
  defaultName: string;
  onSaveProfile: (profile: Profile) => Promise<boolean>;
}) {
  const initial: Profile = profile ?? {
    name: defaultName,
    niche: "",
    audience: "",
    language: "English",
    region: "IN",
    formats: ["Reel", "Short"],
    capacity: 2,
  };

  return (
    <Form
      onSubmit={(v, d) =>
        onSaveProfile({
          name: String(v.name),
          niche: String(v.niche),
          audience: String(v.audience),
          language: String(v.language),
          region: String(v.region),
          capacity: +v.capacity,
          formats: d.getAll("formats") as Format[],
        })
      }
    >
      <h2>Creator details</h2>
      {Object.entries({
        name: "Name",
        niche: "Niche",
        audience: "Target audience",
        language: "Content language",
        region: "Region (country code)",
        capacity: "Posts per week",
      }).map(([key, label]) => (
        <Field
          name={key}
          key={key}
          label={label}
          type={key === "capacity" ? "number" : "text"}
          value={initial[key as Exclude<keyof Profile, "formats" | "is_demo">]}
        />
      ))}
      <div className="wide">
        Preferred formats
        <div className="row wrap">
          {formats.map((f) => (
            <label className="check" key={f}>
              <input
                type="checkbox"
                name="formats"
                value={f}
                defaultChecked={initial.formats.includes(f)}
              />
              {f}
            </label>
          ))}
        </div>
      </div>
      <button className="primary">Save profile</button>
    </Form>
  );
}

function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [workspace, setWorkspace] = useState<WorkspacePayload | null>(null);
  const [page, setPage] = useState(() => {
    const q = new URLSearchParams(location.search);
    return q.has("connected") || q.has("failed") ? 6 : 0;
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const [msg, setMsg] = useState("");

  async function loadWorkspace() {
    try {
      const data = await apiJson<WorkspacePayload>("/api/workspace");
      setWorkspace(data);
      if (location.pathname === "/login") {
        history.replaceState(null, "", "/");
      }
    } catch (err: any) {
      if (err.status === 401) {
        setWorkspace(null);
        if (location.pathname !== "/login") {
          history.replaceState(null, "", "/login");
        }
      } else {
        setMsg(err.message || "Could not load workspace.");
      }
    } finally {
      setAuthChecked(true);
    }
  }

  useEffect(() => {
    loadWorkspace();
  }, []);

  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(""), 4000);
    return () => clearTimeout(t);
  }, [msg]);

  if (!authChecked) {
    return <main>Loading session…</main>;
  }

  if (!workspace) {
    return (
      <AuthScreen
        onAuthenticated={() => {
          history.replaceState(null, "", "/");
          loadWorkspace();
        }}
      />
    );
  }

  const { user, is_demo, profile, goal, posts, trends, recommendations, experiments } =
    workspace;

  function navigate(i: number) {
    setPage(i);
    setMenuOpen(false);
    window.scrollTo(0, 0);
  }

  async function saveProfile(nextProfile: Profile): Promise<boolean> {
    try {
      const res = await apiJson<{
        profile: Profile;
        recommendations: WorkspacePayload["recommendations"];
      }>("/api/profile", {
        method: "PUT",
        body: JSON.stringify(nextProfile),
      });
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              profile: res.profile,
              recommendations: res.recommendations,
            }
          : prev,
      );
      setMsg("Profile saved");
      return true;
    } catch (err: any) {
      setMsg(err.message || "Could not save profile.");
      return false;
    }
  }

  async function saveGoal(nextGoal: Goal): Promise<boolean> {
    try {
      const res = await apiJson<{
        goal: Goal;
        recommendations: WorkspacePayload["recommendations"];
      }>("/api/goals", {
        method: "POST",
        body: JSON.stringify(nextGoal),
      });
      setWorkspace((prev) =>
        prev
          ? { ...prev, goal: res.goal, recommendations: res.recommendations }
          : prev,
      );
      setMsg("Goal saved");
      return true;
    } catch (err: any) {
      setMsg(err.message || "Could not save goal.");
      return false;
    }
  }

  async function saveTags(
    postId: number,
    topic: string,
    format: Format,
  ): Promise<boolean> {
    try {
      const res = await apiJson<{
        post: WorkspacePayload["posts"][number];
        recommendations: WorkspacePayload["recommendations"];
      }>(`/api/posts/${postId}/tags`, {
        method: "PATCH",
        body: JSON.stringify({ topic, format }),
      });
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              posts: prev.posts.map((p) =>
                p.id === postId ? res.post : p,
              ),
              recommendations: res.recommendations,
            }
          : prev,
      );
      setMsg("Post tags saved");
      return true;
    } catch (err: any) {
      setMsg(err.message || "Could not update tags.");
      return false;
    }
  }

  async function addPost(input: {
    title: string;
    platform: Platform;
    format: Format;
    topic: string;
    date: string;
    url: string;
    metrics: WorkspacePayload["posts"][number]["metrics"];
  }): Promise<boolean> {
    try {
      const res = await apiJson<{
        post: WorkspacePayload["posts"][number];
        recommendations: WorkspacePayload["recommendations"];
      }>("/api/posts", {
        method: "POST",
        body: JSON.stringify(input),
      });
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              posts: [res.post, ...prev.posts],
              recommendations: res.recommendations,
            }
          : prev,
      );
      setMsg("Post added");
      return true;
    } catch (err: any) {
      setMsg(err.message || "Could not add post.");
      return false;
    }
  }

  async function importCsv(input: {
    csv: string;
    platform: Platform;
    format: Format;
    topic: string;
  }): Promise<boolean> {
    try {
      const res = await apiJson<{
        importedCount: number;
        posts: WorkspacePayload["posts"];
        recommendations: WorkspacePayload["recommendations"];
      }>("/api/posts/import-csv", {
        method: "POST",
        body: JSON.stringify(input),
      });
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              posts: res.posts,
              recommendations: res.recommendations,
            }
          : prev,
      );
      setMsg(`Imported ${res.importedCount} posts`);
      return true;
    } catch (err: any) {
      setMsg(err.message || "Could not import CSV.");
      return false;
    }
  }

  async function deletePost(postId: number): Promise<boolean> {
    try {
      const res = await apiJson<{
        recommendations: WorkspacePayload["recommendations"];
      }>(`/api/posts/${postId}`, {
        method: "DELETE",
      });
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              posts: prev.posts.filter((p) => p.id !== postId),
              recommendations: res.recommendations,
            }
          : prev,
      );
      setMsg("Post deleted");
      return true;
    } catch (err: any) {
      setMsg(err.message || "Could not delete post.");
      return false;
    }
  }

  async function saveTrend(trend: Trend): Promise<boolean> {
    try {
      const res = await apiJson<{
        trend: Trend;
        recommendations: WorkspacePayload["recommendations"];
      }>("/api/trends", {
        method: "POST",
        body: JSON.stringify(trend),
      });
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              trends: [res.trend, ...prev.trends],
              recommendations: res.recommendations,
            }
          : prev,
      );
      setMsg("Trend reference saved");
      return true;
    } catch (err: any) {
      setMsg(err.message || "Could not save trend reference.");
      return false;
    }
  }

  async function createExperiment(exp: Experiment): Promise<boolean> {
    try {
      const res = await apiJson<{ experiment: Experiment }>(
        "/api/experiments",
        {
          method: "POST",
          body: JSON.stringify(exp),
        },
      );
      setWorkspace((prev) =>
        prev
          ? { ...prev, experiments: [res.experiment, ...prev.experiments] }
          : prev,
      );
      setMsg("Experiment saved");
      return true;
    } catch (err: any) {
      setMsg(err.message || "Could not save experiment.");
      return false;
    }
  }

  async function updateExperiment(
    id: number,
    patch: Pick<Experiment, "format" | "link" | "outcome">,
  ): Promise<boolean> {
    try {
      const res = await apiJson<{ experiment: Experiment }>(
        `/api/experiments/${id}`,
        {
          method: "PATCH",
          body: JSON.stringify(patch),
        },
      );
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              experiments: prev.experiments.map((e) =>
                e.id === id ? res.experiment : e,
              ),
            }
          : prev,
      );
      setMsg("Experiment updated");
      return true;
    } catch (err: any) {
      setMsg(err.message || "Could not update experiment.");
      return false;
    }
  }

  async function logout() {
    await apiJson("/api/auth/logout", { method: "POST", body: "{}" }).catch(
      () => {},
    );
    setWorkspace(null);
    history.replaceState(null, "", "/login");
  }

  const displayName = profile?.name || user.name || user.email;

  return (
    <>
      <aside className={menuOpen ? "open" : ""}>
        <div className="logo">
          <i>
            <b />
            <b />
            <b />
          </i>
          Pulsekit
        </div>
        {nav.map((n, i) => {
          const Icon = icons[i];
          return (
            <React.Fragment key={n}>
              {[0, 5].includes(i) && (
                <small>{i ? "Settings" : "Workspace"}</small>
              )}
              <button
                className={page === i ? "active" : ""}
                onClick={() => navigate(i)}
              >
                <Icon />
                {n}
              </button>
            </React.Fragment>
          );
        })}
        <button className="person" onClick={() => navigate(5)}>
          <strong>
            {displayName
              .split(" ")
              .map((part) => part[0])
              .slice(0, 2)
              .join("")}
          </strong>
          <div>
            {displayName}
            <small>{is_demo ? "Demo account" : user.email}</small>
          </div>
          <ChevronsUpDown />
        </button>
        <button type="button" className="logout-btn" onClick={logout}>
          <LogOut />
          Log out
        </button>
      </aside>

      <main>
        <header>
          <button className="mobile" onClick={() => setMenuOpen(!menuOpen)}>
            <Menu />
          </button>
          <h1>{nav[page]}</h1>
          {is_demo && <span className="demo-badge">DEMO DATA</span>}
        </header>

        {msg && (
          <button className="toast" onClick={() => setMsg("")}>
            {msg}
          </button>
        )}

        {!profile && page !== 5 && (
          <section className="panel row wrap" style={{ marginBottom: 16 }}>
            <span>
              Complete your creator profile to tailor format and region
              recommendations.
            </span>
            <button type="button" onClick={() => navigate(5)}>
              Set up profile <ArrowRight />
            </button>
          </section>
        )}

        {page === 0 && (
          <Dashboard
            posts={posts}
            goal={goal}
            ideas={recommendations}
            onSaveTags={saveTags}
            onAddPost={addPost}
            onImportCsv={importCsv}
            onDeletePost={deletePost}
            navigate={navigate}
            key={goal?.id ?? "no-goal"}
          />
        )}

        {page === 1 && (
          <GoalsView
            goal={goal}
            profile={profile}
            onSaveGoal={saveGoal}
            key={goal?.id ?? "new-goal"}
          />
        )}

        {page === 2 && (
          <div className="stack">
            <button onClick={() => navigate(1)}>
              <Target />
              {goal ? `${goal.kind} · ${goal.platform}` : "Set a goal first"}
              <ChevronRight />
            </button>
            {!recommendations.length && (
              <p className="caption">
                No recommendations yet. Save a goal to generate ideas.
              </p>
            )}
            {recommendations.map((b, i) => (
              <section className="panel brief" key={b.id ?? i}>
                <div className="row wrap">
                  <Brand p={b.platform} />
                  {b.platform} · {b.format} · {b.language}
                  <em>{b.label}</em>
                  <span>Score {b.score.toFixed(2)}</span>
                </div>
                <div className="score-breakdown">
                  <span>Performance {b.performance_score.toFixed(2)}</span>
                  <span>Goal fit {b.goal_fit_score.toFixed(2)}</span>
                  <span>Trend {b.trend_score.toFixed(2)}</span>
                  <span>Feasibility {b.feasibility_score.toFixed(2)}</span>
                </div>
                <h2>
                  {i + 1}. {b.title}
                </h2>
                <p>
                  <b>Hook</b> “{b.hook}”
                </p>
                <p>
                  <b>Outline</b> {b.outline}
                </p>
                <p>
                  <b>Why it fits</b> {b.why}
                </p>
                <p>
                  <b>Evidence</b> {b.note}
                  {b.fallback && " · Fallback/rescaled metric"}
                </p>
                {[...new Set([b.signal, b.audio])].map(
                  (t) =>
                    t && (
                      <p key={t.url}>
                        <a href={t.url} target="_blank" rel="noreferrer">
                          {t.audio ? "Audio" : t.source || "Saved reference"} ·{" "}
                          {t.title} · {t.date}
                        </a>
                      </p>
                    ),
                )}
                <p>
                  <b>Metric to track</b> {b.track}
                  {goal?.target && b.metric === Object.keys(weights(goal))[0]
                    ? ` · Target ${goal.target}`
                    : ""}
                  {goal?.deadline ? ` by ${goal.deadline}` : ""}
                </p>
                <button
                  className="primary"
                  onClick={async () => {
                    if (
                      await createExperiment({
                        recommendation_id: b.id ?? null,
                        title: b.title,
                        format: b.format,
                        metric: b.track,
                        link: "",
                        outcome: "",
                        brief: `${b.hook} ${b.outline} ${b.why} ${b.note} ${b.audio?.url || ""}`.trim(),
                      })
                    ) {
                      navigate(3);
                    }
                  }}
                >
                  <Bookmark />
                  Save experiment
                </button>
              </section>
            ))}
          </div>
        )}

        {page === 3 && (
          <div className="stack">
            {!experiments.length && (
              <button onClick={() => navigate(2)}>
                Save your first idea from recommendations <ArrowRight />
              </button>
            )}
            {experiments.map((e) => (
              <Form
                key={e.id ?? e.title}
                onSubmit={(v) =>
                  e.id != null &&
                  updateExperiment(e.id, {
                    format: v.format as Format,
                    link: String(v.link ?? ""),
                    outcome: String(v.outcome ?? ""),
                  })
                }
              >
                <h2>{e.title}</h2>
                <div className="wide">
                  {e.brief}
                  <p>
                    Track {e.metric} ·{" "}
                    {e.outcome
                      ? "Recorded"
                      : e.link
                        ? "Published"
                        : "Planned"}
                  </p>
                </div>
                <Field
                  label="Publication format"
                  name="format"
                  items={formats}
                  value={e.format}
                />
                <Field
                  label="Published link"
                  name="link"
                  type="url"
                  value={e.link}
                  optional
                />
                <label className="wide">
                  Outcome (manual entry)
                  <textarea name="outcome" defaultValue={e.outcome} />
                </label>
                <button className="primary">Save results</button>
              </Form>
            ))}
          </div>
        )}

        {page === 4 && (
          <div className="stack">
            <p className="caption">
              Add trend references and Instagram audio links manually to include
              them in recommendation scoring.
            </p>
            <Form
              key={trends.length}
              onSubmit={(v) =>
                saveTrend({
                  title: String(v.title),
                  url: String(v.url),
                  topic: String(v.topic),
                  platform: (v.audio ? "Instagram" : v.platform) as Platform,
                  region: String(v.region),
                  date: String(v.date),
                  source: String(v.source || "Manual"),
                  audio: !!v.audio,
                })
              }
            >
              <h2>Add a trend reference</h2>
              <Field name="title" label="Title" />
              <Field name="url" label="Source link" type="url" />
              <Field name="topic" label="Topic" />
              <Field name="platform" label="Platform" items={platforms} />
              <Field
                name="region"
                label="Region"
                value={profile?.region || "IN"}
              />
              <Field name="date" label="Date" type="date" value={iso()} />
              <Field name="source" label="Source" value="Manual" />
              <label className="check">
                <input name="audio" type="checkbox" />
                Instagram audio
              </label>
              <button className="primary">
                <Plus />
                Save reference
              </button>
            </Form>
            {trends.map((t, i) => (
              <section className="panel" key={t.id ?? i}>
                <div className="row">
                  {t.audio ? <AudioLines /> : <Brand p={t.platform} />}
                  <a href={t.url} target="_blank" rel="noreferrer">
                    {t.title}
                  </a>
                </div>
                {t.platform} · {t.topic} · {t.region} · {t.date} ·{" "}
                {t.source || "Manual"}
              </section>
            ))}
          </div>
        )}

        {page === 5 && (
          <ProfileForm
            profile={profile}
            defaultName={user.name}
            onSaveProfile={saveProfile}
          />
        )}

        {page === 6 && <Connections onSynced={loadWorkspace} />}
      </main>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
