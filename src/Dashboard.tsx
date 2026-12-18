import { useState } from "react";
import {
  CalendarDays,
  ArrowUpRight,
  ArrowDownRight,
  Users,
  Eye,
  Send,
  Bookmark,
  Pencil,
  ArrowRight,
  Target,
  Filter,
  Sparkles,
  ChevronDown,
  Plus,
  Upload,
  Trash2,
} from "lucide-react";
import {
  type Goal,
  type Platform,
  type Post,
  type Recommendation,
  type Format,
  metric,
  day,
  iso,
  formats,
  goals,
  platforms,
  platformOf,
  weights,
  labels,
  display,
} from "./shared";

export function Brand({ p }: { p: Platform }) {
  return p === "Instagram" ? (
    <i className="ig">
      <i />
    </i>
  ) : (
    <i className="yt" />
  );
}

function aggregate(rows: Post[], k: string) {
  const values = rows
    .map((x) => metric(x, k))
    .filter((v): v is number => v != null);
  return values.length
    ? values.reduce((a, b) => a + b, 0) /
        (["rate", "engagement", "retention", "ctr"].includes(k)
          ? values.length
          : 1)
    : null;
}

const compact = (n: number) =>
  new Intl.NumberFormat("en", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(n);

function Plot({
  a,
  b = [],
  dates = [],
  k,
  color = "#7254ed",
}: {
  a: (number | null)[];
  b?: (number | null)[];
  dates?: string[];
  k: string;
  color?: string;
}) {
  const [hover, setHover] = useState<number>();
  const big = !!b.length;
  const max = Math.max(1, ...[...a, ...b].map((n) => n ?? 0));
  const step = 10 ** Math.floor(Math.log10(max / 4));
  const limit = Math.ceil(max / 4 / step) * step * 4;
  const x = (i: number) => (a.length > 1 ? (600 * i) / (a.length - 1) : 300);
  const y = (n: number) => 160 - (156 * n) / limit;

  function path(data: typeof a, fill = false) {
    let d = "";
    data.forEach((n, i) => {
      if (n == null) return;
      const prev = data[i - 1];
      const mid = (x(i) + x(i - 1)) / 2;
      d +=
        prev == null
          ? `M${x(i)} ${y(n)}`
          : ` C${mid} ${y(prev)} ${mid} ${y(n)} ${x(i)} ${y(n)}`;
      if (fill && data[i + 1] == null) {
        let j = i;
        while (data[j - 1] != null) j--;
        d += ` L${x(i)} 160 L${x(j)} 160 Z`;
      }
    });
    return d;
  }

  const id = (big ? "chart" : "spark") + k;
  return (
    <div
      className={big ? "plot" : "spark"}
      onMouseLeave={() => setHover(undefined)}
      onMouseMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        if (big && a.length > 1) {
          setHover(
            Math.round(
              Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) *
                (a.length - 1),
            ),
          );
        }
      }}
    >
      {big &&
        [0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="gridline" style={{ bottom: `${i * 25}%` }}>
            <span>{compact((i * limit) / 4)}</span>
          </div>
        ))}
      <svg viewBox="0 0 600 160" preserveAspectRatio="none">
        <defs>
          <linearGradient id={id} x2="0" y2="1">
            <stop stopColor={color} stopOpacity=".24" />
            <stop offset="1" stopColor={color} stopOpacity=".01" />
          </linearGradient>
        </defs>
        <path d={path(a, true)} fill={`url(#${id})`} />
        {big && (
          <path
            d={path(b)}
            fill="none"
            stroke="#beb7dc"
            strokeWidth="2"
            strokeDasharray="5 5"
            vectorEffect="non-scaling-stroke"
          />
        )}
        <path
          d={path(a)}
          fill="none"
          stroke={color}
          strokeWidth={big ? 2.8 : 1.7}
          vectorEffect="non-scaling-stroke"
        />
        {big &&
          a.map(
            (n, i) =>
              n != null &&
              (hover === i || a[i + 1] == null || a[i - 1] == null) && (
                <circle
                  key={i}
                  cx={x(i)}
                  cy={y(n)}
                  r="4"
                  fill={color}
                  stroke="white"
                />
              ),
          )}
      </svg>
      {big &&
        Array.from({ length: 7 }, (_, i) =>
          Math.round((i * (a.length - 1)) / 6),
        ).map((i) => (
          <small key={i} style={{ left: `${x(i) / 6}%` }}>
            {dates[i]}
          </small>
        ))}
      {hover != null && (
        <strong style={{ left: `${Math.min(78, x(hover) / 6)}%` }}>
          {dates[hover]} · {display(a[hover], k)}
          <br />
          Prior · {display(b[hover], k)}
        </strong>
      )}
    </div>
  );
}

const shortDate = (s: string) =>
  new Date(`${s}T00:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });

export function Dashboard({
  posts,
  goal,
  ideas,
  onSaveTags,
  onAddPost,
  onImportCsv,
  onDeletePost,
  navigate,
}: {
  posts: Post[];
  goal: Goal | null;
  ideas: Recommendation[];
  onSaveTags: (postId: number, topic: string, format: Format) => Promise<boolean>;
  onAddPost: (input: {
    title: string;
    platform: Platform;
    format: Format;
    topic: string;
    date: string;
    url: string;
    metrics: Post["metrics"];
  }) => Promise<boolean>;
  onImportCsv: (input: {
    csv: string;
    platform: Platform;
    format: Format;
    topic: string;
  }) => Promise<boolean>;
  onDeletePost: (postId: number) => Promise<boolean>;
  navigate: (n: number) => void;
}) {
  const [platform, setPlatform] = useState<Platform>(
    goal?.platform ?? "Instagram",
  );
  const [days, setDays] = useState(28);
  const [formatFilter, setFormatFilter] = useState("All formats");
  const [selected, setSelected] = useState(0);
  const [limit, setLimit] = useState(5);
  const [editingPost, setEditingPost] = useState<Post | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showCsvModal, setShowCsvModal] = useState(false);
  const [csvText, setCsvText] = useState("");
  const [csvPlatform, setCsvPlatform] = useState<Platform>(platform);
  const [csvFormat, setCsvFormat] = useState<Format>(
    platform === "YouTube" ? "Long-form video" : "Reel",
  );
  const [csvTopic, setCsvTopic] = useState("");
  const [newPost, setNewPost] = useState({
    title: "",
    platform,
    format: (platform === "YouTube" ? "Long-form video" : "Reel") as Format,
    topic: "",
    date: iso(),
    url: "",
    views: "",
    reach: "",
    discovery: "",
    shares: "",
    saves: "",
    likes: "",
    comments: "",
    followers: "",
    subs: "",
    retention: "",
    ctr: "",
    minutes: "",
  });

  const activeGoal: Pick<Goal, "kind" | "platform"> = goal ?? {
    kind: goals[0],
    platform,
  };
  const ig = platform === "Instagram";
  const rows = posts.filter(
    (x) =>
      x.platform === platform &&
      (formatFilter === "All formats" || x.format === formatFilter),
  );
  const dateAt = (i: number) => iso(Date.now() - day * i);
  const current = rows.filter((x) => x.date >= dateAt(days - 1));
  const prior = rows.filter(
    (x) => x.date < dateAt(days - 1) && x.date >= dateAt(2 * days - 1),
  );

  const metricKeys = [
    ...new Set([
      ...Object.keys(weights(activeGoal, platform)),
      ...(ig
        ? ["saves", "views", "reach", "shares", "followers"]
        : ["subs", "views", "minutes", "shares"]),
    ]),
  ].slice(0, 4);

  const dates = Array.from({ length: days }, (_, i) => dateAt(days - i - 1));
  const series = (key: string, offset = 0) =>
    dates.map((_, i) =>
      aggregate(
        rows.filter((x) => x.date === dateAt(offset + days - i - 1)),
        key,
      ),
    );

  const activeMetric = metricKeys[selected] ?? metricKeys[0];
  const topIdea = ideas[0];

  return (
    <>
      <div className="tabs row">
        {(["Instagram", "YouTube"] as const).map((p) => (
          <button
            key={p}
            className={platform === p ? "chosen" : ""}
            onClick={() => {
              setPlatform(p);
              setFormatFilter("All formats");
              setSelected(0);
            }}
          >
            <Brand p={p} />
            {p}
          </button>
        ))}
        <label className="picker">
          <CalendarDays />
          <select
            aria-label="Period"
            value={days}
            onChange={(e) => setDays(+e.target.value)}
          >
            {[7, 14, 28, 56].map((n) => (
              <option key={n} value={n}>
                Last {n} days
              </option>
            ))}
          </select>
          <ChevronDown />
        </label>
      </div>

      <div className="metrics">
        {metricKeys.map((key, i) => {
          const val = aggregate(current, key);
          const prev = aggregate(prior, key);
          const delta = prev && val != null ? (val / prev - 1) * 100 : null;
          const Icon = [Users, Send, Eye, Bookmark][i];
          const color = ["#7254ed", "#129e86", "#3985eb", "#eb893c"][i];
          return (
            <button
              key={key}
              className={`panel stat ${i === selected ? "focus" : ""}`}
              onClick={() => setSelected(i)}
            >
              <span className="row">
                <i style={{ background: `${color}16`, color }}>
                  <Icon />
                </i>
                {labels[key]}
              </span>
              <strong>{display(val, key)}</strong>
              <div className="row">
                {delta != null ? (
                  <em className={delta < 0 ? "down" : ""}>
                    {delta < 0 ? <ArrowDownRight /> : <ArrowUpRight />}
                    {Math.abs(delta).toFixed(1)}%
                  </em>
                ) : (
                  "No comparison"
                )}
                <Plot a={series(key).slice(-14)} k={key} color={color} />
              </div>
            </button>
          );
        })}
      </div>

      <div className="middle">
        <section className="panel chart">
          <div className="row wrap">
            <h2>{labels[activeMetric]}</h2>
            <span className="sample">
              {current.filter((x) => metric(x, activeMetric) != null).length} of{" "}
              {current.length} posts
            </span>
          </div>
          <div className="legend row">
            <i />
            Last {days} days
            <i />
            Previous {days} days
          </div>
          {aggregate(current, activeMetric) == null ? (
            <p>
              No data available for this metric. Try another metric, period, or
              platform.
            </p>
          ) : (
            <Plot
              a={series(activeMetric)}
              b={series(activeMetric, days)}
              dates={dates.map(shortDate)}
              k={activeMetric}
            />
          )}
        </section>

        <section className="panel goal">
          <div className="row">
            <Target />
            Active goal
            <button aria-label="Edit goal" onClick={() => navigate(1)}>
              <Pencil />
            </button>
          </div>
          {goal ? (
            <>
              <h2>{goal.kind}</h2>
              <div className="row">
                <Brand p={goal.platform} />
                {goal.platform} · {goal.capacity} posts/week
              </div>
              {(goal.target || goal.deadline) && (
                <p>
                  {goal.target} {labels[Object.keys(weights(goal))[0]]}{" "}
                  {goal.deadline && `by ${goal.deadline}`}
                </p>
              )}
            </>
          ) : (
            <>
              <h2>No goal saved</h2>
              <p className="caption">
                Set a goal to compute personalized recommendations.
              </p>
            </>
          )}
          <hr />
          <div className="row">
            <Sparkles />
            Top recommendation
          </div>
          <h3>{topIdea?.title || "Create a goal to generate ideas"}</h3>
          <button
            className="primary"
            onClick={() => navigate(goal ? 2 : 1)}
          >
            {goal ? "View recommendations" : "Set up goal"}
            <ArrowRight />
          </button>
        </section>
      </div>

      <section className="panel history">
        <div className="row wrap">
          <h2>Post history</h2>
          <span className="sample">{current.length} posts</span>
          <button
            type="button"
            onClick={() => {
              setNewPost((prev) => ({
                ...prev,
                platform,
                format: platform === "YouTube" ? "Long-form video" : "Reel",
              }));
              setShowAddModal(true);
            }}
          >
            <Plus />
            Add post
          </button>
          <button
            type="button"
            onClick={() => {
              setCsvPlatform(platform);
              setCsvFormat(platform === "YouTube" ? "Long-form video" : "Reel");
              setShowCsvModal(true);
            }}
          >
            <Upload />
            Import CSV
          </button>
          <label className="picker">
            <Filter />
            <select
              aria-label="Filter format"
              value={formatFilter}
              onChange={(e) => setFormatFilter(e.target.value)}
            >
              {[
                "All formats",
                ...new Set([
                  ...formats.filter((f) => platformOf(f) === platform),
                  ...posts
                    .filter((x) => x.platform === platform)
                    .map((x) => x.format),
                ]),
              ].map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
            <ChevronDown />
          </label>
        </div>
        <p className="caption">
          Grouped by publish date · Totals across posts, averages for rates ·{" "}
          {days} days vs previous {days} days
        </p>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Post",
                  "Topic",
                  "Format",
                  ...metricKeys.map((x) => labels[x]),
                  "",
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {current.slice(0, limit).map((x, i) => (
                <tr key={x.id}>
                  <td>
                    <div className="row">
                      <i className={`thumb t${i % 4}`}>
                        {["</>", "{ }", "▂▅▇", "λ"][i % 4]}
                      </i>
                      <div>
                        {x.url ? (
                          <a href={x.url} target="_blank" rel="noreferrer">
                            {x.title}
                          </a>
                        ) : (
                          x.title
                        )}
                        <small>{shortDate(x.date)}</small>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span className="pill">{x.topic}</span>
                  </td>
                  <td>{x.format}</td>
                  {metricKeys.map((key) => (
                    <td key={key}>{display(metric(x, key), key)}</td>
                  ))}
                  <td>
                    <div className="row">
                      <button
                        aria-label="Edit tags"
                        onClick={() => setEditingPost(x)}
                      >
                        <Pencil />
                      </button>
                      <button
                        aria-label="Delete post"
                        onClick={() => onDeletePost(x.id)}
                      >
                        <Trash2 />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!current.length && (
          <div className="row wrap">
            <p className="caption">
              No posts stored for this period/filter yet. Connect your YouTube or
              Instagram account, or upload a CSV / add posts manually.
            </p>
            <button type="button" onClick={() => navigate(6)}>
              Open Connections <ArrowRight />
            </button>
          </div>
        )}
        {limit < current.length && (
          <button onClick={() => setLimit(limit + 10)}>Show more</button>
        )}
      </section>

      {editingPost && (
        <div className="shade">
          <form
            className="panel stack"
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await onSaveTags(
                  editingPost.id,
                  editingPost.topic,
                  editingPost.format,
                )
              ) {
                setEditingPost(null);
              }
            }}
          >
            <h2>Edit tags</h2>
            {editingPost.title}
            <label>
              Topic
              <input
                required
                value={editingPost.topic}
                onChange={(e) =>
                  setEditingPost({ ...editingPost, topic: e.target.value })
                }
              />
            </label>
            <label>
              Format
              <select
                value={editingPost.format}
                onChange={(e) =>
                  setEditingPost({
                    ...editingPost,
                    format: e.target.value as Format,
                  })
                }
              >
                {formats
                  .filter((f) => platformOf(f) === platform)
                  .map((f) => (
                    <option key={f}>{f}</option>
                  ))}
              </select>
            </label>
            <button className="primary">Save tags</button>
            <button type="button" onClick={() => setEditingPost(null)}>
              Cancel
            </button>
          </form>
        </div>
      )}

      {showAddModal && (
        <div className="shade">
          <form
            className="panel form"
            style={{ maxHeight: "90vh", overflow: "auto", maxWidth: 680 }}
            onSubmit={async (e) => {
              e.preventDefault();
              const num = (v: string) =>
                v.trim() === "" ? null : Number(v.trim());
              const ok = await onAddPost({
                title: newPost.title,
                platform: newPost.platform,
                format: newPost.format,
                topic: newPost.topic,
                date: newPost.date,
                url: newPost.url,
                metrics: {
                  views: num(newPost.views),
                  reach: num(newPost.reach),
                  discovery: num(newPost.discovery),
                  shares: num(newPost.shares),
                  saves: num(newPost.saves),
                  likes: num(newPost.likes),
                  comments: num(newPost.comments),
                  followers: num(newPost.followers),
                  subs: num(newPost.subs),
                  retention: num(newPost.retention),
                  ctr: num(newPost.ctr),
                  minutes: num(newPost.minutes),
                },
              });
              if (ok) {
                setShowAddModal(false);
              }
            }}
          >
            <h2 className="wide">Add analytics post</h2>
            <p className="wide caption">
              Leave unknown metrics blank — they are stored as NULL and shown as
              unavailable.
            </p>
            <label>
              Title
              <input
                required
                value={newPost.title}
                onChange={(e) =>
                  setNewPost({ ...newPost, title: e.target.value })
                }
              />
            </label>
            <label>
              Topic
              <input
                required
                value={newPost.topic}
                onChange={(e) =>
                  setNewPost({ ...newPost, topic: e.target.value })
                }
              />
            </label>
            <label>
              Platform
              <select
                value={newPost.platform}
                onChange={(e) => {
                  const p = e.target.value as Platform;
                  setNewPost({
                    ...newPost,
                    platform: p,
                    format: p === "YouTube" ? "Long-form video" : "Reel",
                  });
                }}
              >
                {platforms.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            <label>
              Format
              <select
                value={newPost.format}
                onChange={(e) =>
                  setNewPost({ ...newPost, format: e.target.value as Format })
                }
              >
                {formats
                  .filter((f) => platformOf(f) === newPost.platform)
                  .map((f) => (
                    <option key={f}>{f}</option>
                  ))}
              </select>
            </label>
            <label>
              Publish date
              <input
                type="date"
                required
                value={newPost.date}
                onChange={(e) =>
                  setNewPost({ ...newPost, date: e.target.value })
                }
              />
            </label>
            <label>
              Post URL (optional)
              <input
                type="url"
                value={newPost.url}
                onChange={(e) =>
                  setNewPost({ ...newPost, url: e.target.value })
                }
              />
            </label>
            {(newPost.platform === "Instagram"
              ? ([
                  ["views", "Views"],
                  ["reach", "Accounts reached"],
                  ["discovery", "Non-follower reach"],
                  ["shares", "Shares"],
                  ["saves", "Saves"],
                  ["followers", "Follows gained"],
                  ["retention", "Average % viewed"],
                  ["minutes", "Watch minutes"],
                ] as const)
              : ([
                  ["views", "Views"],
                  ["subs", "Subscribers gained"],
                  ["retention", "Average % viewed"],
                  ["ctr", "CTR (%)"],
                  ["minutes", "Watch minutes"],
                  ["shares", "Shares"],
                  ["likes", "Likes"],
                  ["comments", "Comments"],
                ] as const)
            ).map(([k, label]) => (
              <label key={k}>
                {label}
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={newPost[k]}
                  onChange={(e) =>
                    setNewPost({ ...newPost, [k]: e.target.value })
                  }
                />
              </label>
            ))}
            <button className="primary">Save post</button>
            <button type="button" onClick={() => setShowAddModal(false)}>
              Cancel
            </button>
          </form>
        </div>
      )}

      {showCsvModal && (
        <div className="shade">
          <form
            className="panel form"
            style={{ maxHeight: "90vh", overflow: "auto", maxWidth: 680 }}
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await onImportCsv({
                csv: csvText,
                platform: csvPlatform,
                format: csvFormat,
                topic: csvTopic,
              });
              if (ok) {
                setShowCsvModal(false);
                setCsvText("");
              }
            }}
          >
            <h2 className="wide">Import YouTube Studio / Instagram CSV</h2>
            <p className="wide caption">
              Upload a CSV export (supports YouTube Studio Table export or
              generic columns like title, date, platform, format, topic, views,
              reach, non_follower_reach, shares, saves, subs, retention, ctr,
              minutes).
            </p>
            <label className="wide">
              Select CSV file
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) setCsvText(await file.text());
                }}
              />
            </label>
            <label>
              Default platform (if omitted)
              <select
                value={csvPlatform}
                onChange={(e) => {
                  const p = e.target.value as Platform;
                  setCsvPlatform(p);
                  setCsvFormat(p === "YouTube" ? "Long-form video" : "Reel");
                }}
              >
                {platforms.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            <label>
              Default format (if omitted)
              <select
                value={csvFormat}
                onChange={(e) => setCsvFormat(e.target.value as Format)}
              >
                {formats
                  .filter((f) => platformOf(f) === csvPlatform)
                  .map((f) => (
                    <option key={f}>{f}</option>
                  ))}
              </select>
            </label>
            <label className="wide">
              Default topic (if omitted)
              <input
                value={csvTopic}
                onChange={(e) => setCsvTopic(e.target.value)}
                placeholder="e.g. Python basics"
              />
            </label>
            <label className="wide">
              CSV contents
              <textarea
                required
                rows={7}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder="title,date,platform,format,topic,views,subs,retention,ctr"
              />
            </label>
            <button className="primary">Import CSV</button>
            <button type="button" onClick={() => setShowCsvModal(false)}>
              Cancel
            </button>
          </form>
        </div>
      )}
    </>
  );
}
