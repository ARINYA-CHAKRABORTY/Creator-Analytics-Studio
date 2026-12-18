import { useEffect, useState } from "react";
import { Brand } from "./Dashboard";
import type { Platform } from "./shared";

type ConnectionRow = {
  platform: Platform;
  ready: boolean;
  missing: string[];
  connected: boolean;
  account?: string;
  synced?: string;
  warning?: string;
  busy: boolean;
};

export function Connections({
  onSynced,
}: {
  onSynced: () => Promise<void>;
}) {
  const [rows, setRows] = useState<ConnectionRow[]>([]);
  const [pending, setPending] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    try {
      const res = await fetch("/api/connections");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load connections.");
      setRows(data.providers || []);
    } catch (err: any) {
      setNotice(err.message || "Cannot load account status. Reload to retry.");
    }
  }

  async function runAction(platform: Platform, action: string) {
    if (
      action === "disconnect" &&
      !confirm(
        "Remove this connection, synced posts, and imported regional trends? Manual/CSV posts and saved experiments stay.",
      )
    ) {
      return;
    }

    setPending(`${platform}:${action}`);
    setNotice("");
    try {
      const res = await fetch(`/api/connections/${platform}/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Check configuration and try again.");
      }
      if (data.url) {
        window.location.assign(data.url);
        return;
      }
      setNotice(
        action === "disconnect"
          ? `${platform} disconnected.`
          : `${data.count ?? 0} items synced from ${platform}.`,
      );
      await onSynced();
    } catch (err: any) {
      setNotice(err.message || "Connection action failed.");
    } finally {
      await load();
      setPending("");
    }
  }

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const failed = q.get("failed");
    const connected = q.get("connected") as Platform | null;
    if (failed) {
      setNotice(
        `${failed} sign-in cancelled or denied. Check your OAuth app configuration in .env and try again.`,
      );
    }
    if (connected) {
      history.replaceState(null, "", "/");
      runAction(connected, "sync");
    } else {
      if (failed) history.replaceState(null, "", "/");
      load();
    }
  }, []);

  return (
    <div className="stack">
      <section className="panel">
        <h2>Connect your analytics accounts</h2>
        <p className="caption">
          Sync real YouTube and Instagram metrics via OAuth, or import YouTube
          Studio / Instagram CSV exports directly from your Dashboard.
        </p>
      </section>

      {notice && (
        <section className="panel" role="status">
          {notice}
        </section>
      )}

      {rows.map((row) => (
        <section key={row.platform} className="panel stack">
          <h2 className="row">
            <Brand p={row.platform} />
            {row.platform} {row.account ? `· ${row.account}` : ""}
          </h2>
          <p>
            {row.connected ? "Connected" : "Not connected"} · Last synced{" "}
            {row.synced ? new Date(row.synced).toLocaleString() : "Never"}
          </p>
          {!row.ready && (
            <p className="caption">
              OAuth setup required in <code>.env</code>:{" "}
              {row.missing.join(", ")}. See <code>README.md</code> for setup
              steps, or use CSV import on the Dashboard right away.
            </p>
          )}
          {row.warning && <p className="caption">{row.warning}</p>}
          <div className="row wrap">
            {row.ready && (
              <button
                type="button"
                className="primary"
                disabled={!!pending || row.busy}
                onClick={() => runAction(row.platform, "start")}
              >
                {row.connected ? "Reconnect" : `Connect ${row.platform}`}
              </button>
            )}
            {row.connected && (
              <>
                <button
                  type="button"
                  disabled={!!pending || row.busy}
                  onClick={() => runAction(row.platform, "sync")}
                >
                  Sync now
                </button>
                {row.platform === "YouTube" && (
                  <button
                    type="button"
                    disabled={!!pending || row.busy}
                    onClick={() => runAction(row.platform, "popular")}
                  >
                    Import popular videos
                  </button>
                )}
                <button
                  type="button"
                  disabled={!!pending || row.busy}
                  onClick={() => runAction(row.platform, "disconnect")}
                >
                  Disconnect
                </button>
              </>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
