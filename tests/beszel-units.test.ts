import assert from "node:assert/strict";
import { test, vi } from "vite-plus/test";
import { createBeszelClient, originOf } from "../src/beszel/client.ts";
import { createDetailLoader } from "../src/beszel/detail-loader.ts";
import {
  buildSystemSummaryText,
  formatGb,
  formatMemoryMb,
  formatRate,
  formatShortRate,
} from "../src/beszel/format.ts";
import { buildAttention, sortSystems, summarizeFleet } from "../src/beszel/metrics.ts";
import type { Detail, SystemRecord } from "../src/beszel/types.ts";
import { createAlertMonitor, detectAlertTransitions } from "../src/domain/alerts.ts";
import { parseInboxContent } from "../src/inbox/parser.ts";
import { createBeszelStore } from "../src/store.ts";
import { buildTray } from "../src/ui/surfaces/tray.ts";
import type { SurfaceContext } from "../src/ui/surfaces/types.ts";
import { host, requestURL, type FetchInput } from "./helpers.ts";

test("BeszelClient deduplicates concurrent logins with single-flight auth and re-auths on 401", async () => {
  let authCalls = 0;
  let expiredOnce = false;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url: FetchInput, init?: RequestInit) => {
    const path = requestURL(url);
    if (path.includes("auth-with-password")) {
      authCalls++;
      return Response.json({ token: `tok-${authCalls}` });
    }
    const authHeader = new Headers(init?.headers).get("Authorization");
    if (path.includes("/need-reauth") && !expiredOnce && authHeader === "Bearer tok-1") {
      expiredOnce = true;
      return new Response(null, { status: 401 });
    }
    return Response.json({ ok: true, authHeader });
  });

  const client = createBeszelClient(() => ({
    baseUrl: "https://beszel.example",
    email: "ops@example.com",
    password: "secret",
  }));

  // 3 concurrent calls on a cold session must share a single login request.
  const results = await Promise.all([
    client.get<{ ok: boolean }>("/api/collections/systems/records", { perPage: 10 }),
    client.get<{ ok: boolean }>("/api/collections/alerts/records", { perPage: 10 }),
    client.get<{ ok: boolean }>("/api/collections/containers/records", { filter: 'system="s1"' }),
  ]);
  assert.equal(authCalls, 1);
  assert.ok(results.every((r) => r.ok));

  // A 401 response invalidates the token and retries once with a fresh token.
  const retried = await client.get<{ authHeader: string }>("/api/need-reauth");
  assert.equal(authCalls, 2);
  assert.equal(retried.authHeader, "Bearer tok-2");

  // Explicit reset clears cached token immediately.
  client.reset();
  await client.get("/api/collections/systems/records");
  assert.equal(authCalls, 3);
});

test("parseInboxContent handles JSON Shoutrrr payloads, malformed JSON, and plain text fallback", () => {
  const json = parseInboxContent(
    JSON.stringify({ title: "web-01 CPU 95%", message: "High load for 5m" }),
    "Beszel #1",
    true,
  );
  assert.deepEqual(json, { title: "web-01 CPU 95%", body: "High load for 5m" });

  const invalidJson = parseInboxContent("{not-json}\nsecond line", "Beszel #2", true);
  assert.deepEqual(invalidJson, { title: "{not-json}", body: "second line" });

  const keepSubject = parseInboxContent("Disk reached 92% on /var", "db-01 Disk Alert", false);
  assert.deepEqual(keepSubject, {
    title: "db-01 Disk Alert",
    body: "Disk reached 92% on /var",
  });
});

test("detectAlertTransitions emits once on state entry and re-arms after recovery", () => {
  const hotSys = [
    { id: "s1", name: "app", status: "up" as const, info: { cpu: 94, mp: 30, dp: 20 } },
  ];
  const coolSys = [
    { id: "s1", name: "app", status: "up" as const, info: { cpu: 20, mp: 30, dp: 20 } },
  ];

  const t1 = detectAlertTransitions(hotSys, new Set(), new Set(), 90, "zh");
  assert.equal(t1.transitions.length, 1);
  assert.equal(t1.transitions[0]!.title, "app CPU 94%");

  const t2 = detectAlertTransitions(hotSys, t1.nextDown, t1.nextHot, 90, "zh");
  assert.equal(t2.transitions.length, 0, "持续超阈不应重复触发");

  const t3 = detectAlertTransitions(coolSys, t2.nextDown, t2.nextHot, 90, "zh");
  const t4 = detectAlertTransitions(hotSys, t3.nextDown, t3.nextHot, 90, "zh");
  assert.equal(t4.transitions.length, 1, "恢复正常后再次超阈应重新触发");
});

test("buildAttention deduplicates offline Status rules and triggered resource rules", () => {
  const items = buildAttention(
    [
      { id: "s1", name: "edge", status: "down" },
      { id: "s2", name: "api", status: "up", info: { cpu: 96, mp: 40, dp: 20 } },
    ],
    [
      { id: "a1", system: "s1", name: "Status", triggered: true },
      { id: "a2", system: "s2", name: "CPU Usage", triggered: true, value: 90 },
    ],
    90,
    "en",
  );
  assert.deepEqual(
    items.map((i) => `${i.kind}:${i.systemId}`),
    ["offline:s1", "alert:s2"],
  );
});

test("pretty-bytes formatting helpers preserve compact and standard binary units", () => {
  assert.equal(formatMemoryMb(1536), "1.5 GB");
  assert.equal(formatMemoryMb(128), "128 MB");
  assert.equal(formatGb(4.5), "4.5 GB");
  assert.equal(formatGb(1536), "1.5 TB");
  assert.equal(formatRate(2_621_440, false), "2.5 MB/s");
  assert.equal(formatRate(2_621_440, true), "2.5M/s");
  assert.equal(formatRate(500, true), "500B/s");
  assert.equal(formatShortRate(2_621_440), "2.5M");
  assert.equal(formatRate(null), "—");
});

test("detail loader sends skipTotal=1 and batches Wave 1 metadata with stats into a single publish", async () => {
  const seenUrls: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url: FetchInput) => {
    const path = requestURL(url);
    seenUrls.push(path);
    if (path.includes("auth-with-password")) return Response.json({ token: "tok" });
    if (path.includes("system_details")) return Response.json({ id: "s1", cores: 8 });
    if (path.includes("containers")) {
      return Response.json({ items: [{ id: "c1", name: "web", status: "running" }] });
    }
    if (path.includes("system_stats")) {
      await new Promise((r) => setTimeout(r, 15));
      return Response.json({ items: [{ created: new Date().toISOString(), stats: { cpu: 42 } }] });
    }
    return Response.json({ items: [] });
  });

  const client = createBeszelClient(() => ({
    baseUrl: "https://beszel.example",
    email: "ops@example.com",
    password: "secret",
  }));
  let current: Detail | null = null;
  let publishes = 0;
  const loader = createDetailLoader(client, {
    getConnectionKey: () => "conn",
    getActiveTarget: () => ({ id: "s1", period: "1h" }),
    hasSystem: () => true,
    getLang: () => "zh",
    getCurrentDetail: () => current,
    setDetail: (d) => {
      current = d;
      if (d) publishes++;
    },
    setLoading: () => {},
    onError: () => {},
  });

  await loader.open("s1", "1h");
  assert.equal(publishes, 1, "Wave 1 应合并元数据与曲线一次发布，且空服务/硬盘不重复触发渲染");
  assert.equal(current!.points.length, 1);
  assert.equal(current!.containers.length, 1);
  assert.equal(current!.details?.cores, 8);
  const listUrls = seenUrls.filter((u) => u.includes("/records?"));
  assert.ok(listUrls.length >= 4);
  assert.ok(
    listUrls.every((u) => new URL(u).searchParams.get("skipTotal") === "1"),
    "所有 PocketBase 列表查询均应携带 skipTotal=1",
  );
});

test("store watchInvalidation fires synchronously without depending on Vue async flushJobs", () => {
  host();
  const store = createBeszelStore(() => {});
  let ticks = 0;
  store.watchInvalidation(() => {
    ticks++;
  });
  store.detailIdRef.value = "s1";
  assert.equal(ticks, 1, "状态变更必须同步通知宿主 invalidate，避免被异步微任务中断卡死");
  store.searchQueryRef.value = "web";
  assert.equal(ticks, 2);
});

test("single-flight login is not aborted when one caller cancels, and originOf validates URLs strictly", async () => {
  assert.equal(originOf("https://beszel.example.com/path"), "https://beszel.example.com");
  assert.equal(originOf("10.0.0.2:8090"), "http://10.0.0.2:8090");
  assert.equal(originOf("ftp://beszel.example.com"), "");
  assert.equal(originOf("javascript:alert(1)"), "");
  assert.equal(originOf("https://user:pass@beszel.example.com"), "");
  assert.equal(originOf("not a valid url"), "");

  let authCalls = 0;
  let releaseAuth!: (res: Response) => void;
  const authStarted = new Promise<void>((resolve) => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url: FetchInput) => {
      const path = requestURL(url);
      if (path.includes("auth-with-password")) {
        authCalls++;
        resolve();
        return new Promise<Response>((res) => {
          releaseAuth = res;
        });
      }
      return Response.json({ ok: true });
    });
  });

  const client = createBeszelClient(() => ({
    baseUrl: "https://beszel.example",
    email: "ops@example.com",
    password: "secret",
  }));
  const abortA = new AbortController();
  const abortB = new AbortController();

  const reqA = client.get<{ ok: boolean }>("/api/a", undefined, abortA.signal);
  const reqB = client.get<{ ok: boolean }>("/api/b", undefined, abortB.signal);
  await authStarted;
  abortA.abort(new Error("caller-a-cancelled"));
  await assert.rejects(reqA, /caller-a-cancelled/);

  releaseAuth(Response.json({ token: "shared-token" }));
  const resB = await reqB;
  assert.equal(resB.ok, true);
  assert.equal(authCalls, 1);
});

test("missing or NaN metrics never produce NaN in sorting, summary, or text output, and low-bandwidth tray spark keeps non-zero ratios", () => {
  const systems: SystemRecord[] = [
    {
      id: "s1",
      name: "broken",
      status: "up",
      info: { cpu: Number.NaN, mp: undefined as unknown as number, dp: Number.NaN },
    },
    { id: "s2", name: "healthy", status: "up", info: { cpu: 40, mp: 50, dp: 20 } },
  ];
  const sorted = sortSystems(systems, "severity", true);
  assert.equal(sorted.length, 2);
  const summary = summarizeFleet(systems);
  assert.equal(Number.isFinite(summary.avgCpu), true);
  assert.equal(Number.isFinite(summary.avgMem), true);
  assert.doesNotMatch(buildSystemSummaryText(systems[0]!, null, "en"), /NaN/);

  const ctx = {
    lang: "en",
    configured: true,
    refreshing: false,
    serverUrl: "https://beszel.example",
    systems,
    fleetSummary: summary,
    attentionItems: [],
    fleetHistory: [
      { ts: 1, avgCpu: 10, bandwidthBytes: 120 },
      { ts: 2, avgCpu: 20, bandwidthBytes: 380 },
      { ts: 3, avgCpu: 15, bandwidthBytes: 210 },
    ],
    inboxAlerts: [],
    inboxUnreadKeys: new Set<string>(),
    updatedAt: Date.now(),
    stale: false,
    errorKind: "",
    errorMessage: "",
    verdictText: "All 2 up",
    verdictTone: "success",
    trayFormat: "rate_spark",
    notchMetric: "online",
    activeNotchActivity: null,
    widgetMode: "overview",
    widgetSystem: "",
    selectedSystemId: null,
    detail: null,
    caps: {
      trayContent: true,
      trayContentIcon: false,
      notch: false,
      notchActivity: false,
      widgetChart: false,
    },
    onRefresh: () => {},
    onOpenBeszel: () => {},
    onOpenSystem: () => {},
  } satisfies SurfaceContext;
  const tray = buildTray(ctx);
  const content = tray.content as {
    children?: { type?: string; props?: Record<string, unknown> }[];
  };
  const chart = content.children?.find((c) => c.type === "Chart");
  assert.ok(chart);
  const pts = (chart.props!.series as { points: { y: number }[] }[])[0]!.points;
  assert.deepEqual(
    pts.map((p) => p.y),
    [120, 380, 210],
  );
});

test("Linux suppresses notch activity and inbox notifications never expose raw alert titles", () => {
  host();
  const expanded: number[] = [];
  const sentBodies: string[] = [];
  const activities: unknown[] = [];
  Object.assign($metrix, {
    platform: "linux",
    notch: {
      setState: async (_state: string, opts?: { durationMs?: number }) => {
        expanded.push(opts?.durationMs ?? 0);
        return "ok";
      },
    },
  });
  Object.assign(globalThis, {
    Notification: class {
      onclick: (() => void) | null = null;
      constructor(_title: string, opts?: { body?: string }) {
        sentBodies.push(opts?.body ?? "");
      }
    },
  });

  const monitor = createAlertMonitor({
    canNotchActivity: () => true,
    canNotchSetState: () => true,
    setNotchActivity: (activity) => activities.push(activity),
    onNotificationClick: () => {},
  });
  monitor.processInboxAlert(
    {
      key: "b:1",
      inboxId: "b",
      seq: 1,
      source: "webhook",
      title: "SECRET-DB-CREDENTIAL-ALERT",
      body: "sensitive payload",
      sender: "beszel",
      receivedAt: 1000,
      severity: "critical",
      loaded: true,
    },
    true,
    "en",
  );
  assert.deepEqual(activities, []);
  assert.deepEqual(expanded, []);
  assert.equal(sentBodies.length, 1);
  assert.doesNotMatch(sentBodies[0]!, /SECRET-DB-CREDENTIAL-ALERT/);
});

test("ghostIconButton dims disabled state without hover/active and respects prefers-reduced-motion", async () => {
  host();
  vi.resetModules();
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: q.includes("prefers-reduced-motion"),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  try {
    const { ghostIconButton } = await import("../src/ui/theme.ts");
    const btn = ghostIconButton("refresh", () => {}, {
      key: "r",
      tooltip: "Refresh",
      disabled: true,
      spinning: true,
    });
    const tw = String(btn.props?.tw ?? "");
    assert.match(tw, /\bopacity-45\b/);
    assert.doesNotMatch(tw, /hover:|active:/);
    const icon = (btn.children as { props?: Record<string, unknown> }[])[0];
    assert.equal(icon?.props?.keyframes, undefined);
  } finally {
    vi.unstubAllGlobals();
  }
});
