import { clamp } from "es-toolkit";
import { formatRate, levelTone, statusTone, statusWord, uptime } from "../../beszel/format.ts";
import { resolveWidgetSystem, sortSystems, systemBandwidthBytes } from "../../beszel/metrics.ts";
import { t, type Lang } from "../../host/bridge.ts";
import { SERVER_SVG } from "../icons.ts";
import { clock, h, type Tone, type VNode } from "../kit.ts";
import { PAL } from "../theme.ts";
import type { SurfaceContext } from "./types.ts";

type Family = "small" | "medium" | "large";
type WidgetColor = "primary" | "secondary" | typeof PAL.indigo | "success" | "warning" | "error";

const TONE_COLOR: Record<Tone, WidgetColor> = {
  success: "success",
  warning: "warning",
  danger: "error",
  accent: PAL.indigo,
  muted: "secondary",
};

const wColor = (tone: Tone): WidgetColor => TONE_COLOR[tone];
const pct = (v: number) => (Number.isFinite(v) ? `${Math.round(v)}%` : "—");
const wText = (text: string, props: Record<string, unknown> = {}) =>
  h("Text", { text, maxLines: 1, ...props });

function wRow(left: VNode, right: VNode, gap = 8): VNode {
  return h("Row", { gap, alignItems: "center" }, left, h("Spacer"), right);
}

function wHeader(title: string, trailing?: VNode | null): VNode {
  return h(
    "Row",
    { gap: 5, alignItems: "center", ...($metrix.platform === "windows" ? { height: 24 } : {}) },
    h("Icon", { svg: SERVER_SVG, size: 14, color: PAL.indigo }),
    wText(title === "Beszel" ? "BESZEL" : title, { fontSize: 12, fontWeight: 700 }),
    h("Spacer"),
    $metrix.platform === "windows" ? null : (trailing ?? null),
  );
}

function wNote(header: VNode, message: string, detail?: string): VNode {
  return h(
    "Column",
    { gap: 6 },
    header,
    h("Spacer"),
    wText(message, { fontSize: 13, fontWeight: 600, maxLines: 2 }),
    detail ? wText(detail, { fontSize: 11, color: "secondary", maxLines: 3 }) : null,
    h("Spacer"),
  );
}

function wBar(label: string, value: number, normal: string): VNode {
  return h(
    "Column",
    { gap: 4 },
    wRow(
      wText(label, { fontSize: 10, color: "secondary" }),
      wText(pct(value), { fontSize: 12, fontWeight: 700 }),
      6,
    ),
    h("Progress", {
      value: Number.isFinite(value) ? clamp(value / 100, 0, 1) : 0,
      color: value >= 65 ? wColor(levelTone(value)) : normal,
    }),
  );
}

function metricBarsGrid(info: { cpu: number; mp: number; dp: number }, lang: Lang): VNode {
  return h(
    "Grid",
    { columns: 3, gap: 10 },
    wBar("CPU", info.cpu, PAL.indigo),
    wBar(t(lang, "内存", "MEM"), info.mp, PAL.emerald),
    wBar(t(lang, "磁盘", "DSK"), info.dp, PAL.purple),
  );
}

function snapshotNotice(ctx: SurfaceContext): VNode | null {
  if (ctx.errorKind && ctx.errorMessage) {
    return wText(ctx.errorMessage, { fontSize: 10, color: "warning" });
  }
  if (ctx.stale && ctx.updatedAt > 0) {
    return wText(t(ctx.lang, `数据停在 ${clock(ctx.updatedAt)}`, `As of ${clock(ctx.updatedAt)}`), {
      fontSize: 10,
      color: "warning",
    });
  }
  return null;
}

function singleSystemWidget(ctx: SurfaceContext, family: Family): VNode {
  const { lang } = ctx;
  const system = resolveWidgetSystem(ctx.systems, ctx.widgetSystem, ctx.selectedSystemId);
  const notice = snapshotNotice(ctx);
  const header = wHeader(
    system?.name || "Beszel",
    system
      ? wText(statusWord(system.status, lang), {
          fontSize: 11,
          fontWeight: 600,
          color: wColor(statusTone(system.status)),
        })
      : null,
  );
  if (!system) return wNote(header, t(lang, "暂无主机", "No servers yet"));
  const info = system.info;
  if (system.status !== "up" || !info) {
    return wNote(header, statusWord(system.status, lang), system.host || info?.h || "");
  }
  if (family === "small") {
    return h(
      "Column",
      { gap: 6 },
      header,
      notice,
      h("Divider"),
      h("Spacer"),
      wBar("CPU", info.cpu, PAL.indigo),
      wBar(t(lang, "内存", "MEM"), info.mp, PAL.emerald),
      wBar(t(lang, "磁盘", "DSK"), info.dp, PAL.purple),
    );
  }
  const bw = systemBandwidthBytes(info);
  const bars = metricBarsGrid(info, lang);
  if (family === "medium") {
    return h(
      "Column",
      { gap: 8 },
      header,
      notice,
      h("Spacer"),
      bars,
      wRow(
        wText(uptime(info.u, lang), { fontSize: 11, color: "secondary" }),
        wText(bw !== null ? formatRate(bw, true) : system.host || "", {
          fontSize: 11,
          color: "secondary",
        }),
      ),
    );
  }

  const pts = ctx.detail?.id === system.id ? ctx.detail.points : [];
  const pickSeries = (pick: (s: (typeof pts)[number]["stats"]) => number | undefined) =>
    pts
      .map((p) => pick(p.stats))
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v))
      .slice(-48);
  const cpuPts = pickSeries((s) => s.cpu);
  const memPts = pickSeries((s) => s.mp);

  return h(
    "Column",
    { gap: 10 },
    header,
    notice,
    h("Divider"),
    bars,
    ctx.caps.widgetChart && (cpuPts.length > 1 || memPts.length > 1)
      ? h("Chart", {
          type: "line",
          height: 86,
          yDomain: [0, 100],
          strokeWidth: 1.5,
          series: [
            ...(cpuPts.length > 1 ? [{ color: PAL.indigo, points: cpuPts }] : []),
            ...(memPts.length > 1 ? [{ color: PAL.emerald, points: memPts }] : []),
          ],
        })
      : null,
    h("Divider"),
    wRow(
      wText(t(lang, "运行", "Uptime"), { fontSize: 11, color: "secondary" }),
      wText(uptime(info.u, lang), { fontSize: 11 }),
    ),
    bw !== null
      ? wRow(
          wText(t(lang, "网络", "Network"), { fontSize: 11, color: "secondary" }),
          wText(formatRate(bw), { fontSize: 11 }),
        )
      : null,
    h("Spacer"),
  );
}

function unreadInboxSummary(count: number, lang: Lang): string {
  return t(lang, `${count} 条未读告警`, `${count} unread ${count === 1 ? "alert" : "alerts"}`);
}

function alertsWidget(ctx: SurfaceContext, family: Family): VNode {
  const { lang, systems, attentionItems: attn, inboxUnreadKeys, inboxAlerts } = ctx;
  const unreadInboxCount = inboxUnreadKeys.size;
  const total = attn.length + unreadInboxCount;
  const notice = snapshotNotice(ctx);
  const header = wHeader(
    "Beszel",
    family === "small" || !total
      ? null
      : wText(t(lang, `${total} 项告警`, `${total} alerts`), {
          fontSize: 11,
          fontWeight: 600,
          color: "warning",
        }),
  );
  if (total === 0) {
    return wNote(
      header,
      t(lang, "全部正常", "All clear"),
      notice
        ? ctx.errorMessage ||
            t(lang, `数据停在 ${clock(ctx.updatedAt)}`, `As of ${clock(ctx.updatedAt)}`)
        : t(lang, `${systems.length} 台主机运行平稳`, `${systems.length} servers healthy`),
    );
  }
  if (family === "small") {
    return h(
      "Column",
      { gap: 4 },
      header,
      notice,
      h("Spacer"),
      wText(String(total), { fontSize: 30, fontWeight: 700, color: "error" }),
      // Never expose raw Inbox titles on persistent desktop widgets.
      wText(attn[0]?.title || unreadInboxSummary(unreadInboxCount, lang), {
        fontSize: 11,
        color: "secondary",
        maxLines: 2,
      }),
    );
  }
  const hasCriticalInbox = inboxAlerts.some(
    (a) => inboxUnreadKeys.has(a.key) && a.severity === "critical",
  );
  const combined = [
    ...attn.map((i) => ({ title: i.title, sub: i.detail, critical: i.severity === "critical" })),
    ...(unreadInboxCount > 0
      ? [
          {
            title: unreadInboxSummary(unreadInboxCount, lang),
            sub: t(lang, "收件箱", "Inbox"),
            critical: hasCriticalInbox,
          },
        ]
      : []),
  ].slice(0, family === "medium" ? 3 : 6);

  return h(
    "Column",
    { gap: 8 },
    header,
    notice,
    ...combined.flatMap((item) => [
      h("Divider"),
      wRow(
        wText(item.title, {
          fontSize: 12,
          fontWeight: 600,
          color: item.critical ? "error" : "warning",
        }),
        wText(item.sub, { fontSize: 11, color: "secondary" }),
      ),
    ]),
    h("Spacer"),
  );
}

function overviewWidget(ctx: SurfaceContext, family: Family): VNode {
  const { lang, systems, fleetSummary: summary } = ctx;
  const windows = $metrix.platform === "windows";
  const color = wColor(ctx.verdictTone);
  const showHeaderVerdict =
    family !== "small" && systems.length > 0 && !(family === "large" && color === "success");
  const showInlineVerdict = windows && showHeaderVerdict && color !== "success";
  const header = wHeader(
    "Beszel",
    showHeaderVerdict ? wText(ctx.verdictText, { fontSize: 11, fontWeight: 600, color }) : null,
  );
  if (!ctx.configured) {
    return wNote(
      header,
      t(lang, "未连接", "Not connected"),
      t(lang, "在设置中填写地址与账号", "Enter server URL and account in settings"),
    );
  }
  if (!systems.length) return wNote(header, ctx.verdictText);

  const online = `${summary.up} / ${summary.total}`;
  const cpu = summary.up ? pct(summary.avgCpu) : "—";
  const bandwidth = summary.up ? formatRate(summary.totalBandwidthBytes, true) : "—";
  const stat = (label: string, value: string, ink: WidgetColor = "primary") =>
    h(
      "Column",
      { gap: 2 },
      wText(label, { fontSize: 10, color: "secondary" }),
      wText(value, { fontSize: value.length > 6 ? 12 : 15, fontWeight: 700, color: ink }),
    );
  if (family === "small") {
    return h(
      "Column",
      { gap: 4 },
      header,
      h("Divider"),
      h("Spacer"),
      wRow(
        wText(online, { fontSize: 21, fontWeight: 700 }),
        wText(t(lang, "在线", "UP"), { fontSize: 10, color: "secondary" }),
      ),
      color === "success" ? null : wText(ctx.verdictText, { fontSize: 11, color }),
      h("Spacer"),
      h("Grid", { columns: 2, gap: 6 }, stat("CPU", cpu), stat(t(lang, "带宽", "NET"), bandwidth)),
    );
  }
  const large = family === "large";
  const hosts = sortSystems(systems, "severity", true).slice(
    0,
    large ? 5 : windows ? (showInlineVerdict ? 2 : 3) : 4,
  );
  const col = (value: string, ink: WidgetColor = "secondary", wide = false) =>
    h(
      "Column",
      { width: wide ? 64 : 42, alignItems: "end" },
      wText(value, { fontSize: 11, fontWeight: 600, color: ink }),
    );
  const reading = (value: number | undefined) =>
    col(
      value === undefined ? "—" : pct(value),
      value === undefined ? "secondary" : value >= 65 ? wColor(levelTone(value)) : "primary",
    );
  const spark = ctx.fleetHistory.slice(-32).map((sample) => sample.avgCpu);
  return h(
    "Column",
    { gap: large ? 6 : 4 },
    header,
    showInlineVerdict ? wText(ctx.verdictText, { fontSize: 11, fontWeight: 600, color }) : null,
    h("Divider"),
    large
      ? h(
          "Grid",
          { columns: 3, gap: 5 },
          stat(t(lang, "在线", "ONLINE"), online, summary.down ? "error" : "primary"),
          stat(
            t(lang, "平均 CPU", "AVG CPU"),
            cpu,
            summary.avgCpu >= 65 ? wColor(levelTone(summary.avgCpu)) : "primary",
          ),
          stat(t(lang, "带宽", "BANDWIDTH"), bandwidth),
        )
      : null,
    large && ctx.caps.widgetChart && spark.length > 1
      ? h("Chart", {
          type: "line",
          height: 32,
          yDomain: [0, 100],
          strokeWidth: 1.5,
          series: [{ color: PAL.indigo, points: spark }],
        })
      : null,
    h(
      "Row",
      { gap: 4, alignItems: "center" },
      wText(t(lang, "主机", "HOST"), { fontSize: 10, color: "secondary" }),
      h("Spacer"),
      col("CPU"),
      col(t(lang, "内存", "MEM")),
      col(t(lang, "磁盘", "DSK")),
      large ? col(t(lang, "运行", "UPTIME"), "secondary", true) : null,
    ),
    ...hosts.flatMap((system) => {
      const info = system.status === "up" ? system.info : undefined;
      const ink = wColor(statusTone(system.status));
      return [
        large ? h("Divider") : null,
        h(
          "Row",
          { gap: 4, alignItems: "center" },
          wText(system.name, { fontSize: 12, fontWeight: 600, color: info ? "primary" : ink }),
          h("Spacer"),
          reading(info?.cpu),
          reading(info?.mp),
          !large && !info ? col(statusWord(system.status, lang), ink) : reading(info?.dp),
          large
            ? col(
                info ? uptime(info.u, lang) : statusWord(system.status, lang),
                info ? "secondary" : ink,
                true,
              )
            : null,
        ),
      ];
    }),
    large && systems.length > hosts.length
      ? wText(
          t(
            lang,
            `另 ${systems.length - hosts.length} 台`,
            `${systems.length - hosts.length} more`,
          ),
          { fontSize: 11, color: "secondary" },
        )
      : null,
    h("Spacer"),
  );
}

export function buildWidgets(
  ctx: SurfaceContext,
  knownEmpty: boolean,
): Record<Family, VNode> | undefined {
  if (knownEmpty) return undefined;
  const render = (family: Family) => {
    if (!ctx.configured) return overviewWidget(ctx, family);
    if (ctx.widgetMode === "system") return singleSystemWidget(ctx, family);
    if (ctx.widgetMode === "alerts") return alertsWidget(ctx, family);
    return overviewWidget(ctx, family);
  };
  const windows = $metrix.platform === "windows";
  return {
    small: render(windows ? "medium" : "small"),
    medium: render(windows ? "small" : "medium"),
    large: render("large"),
  };
}
