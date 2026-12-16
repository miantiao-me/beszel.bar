import { formatRate, statusTone, statusWord, uptime } from "../../beszel/format.ts";
import { peakUsage, systemBandwidthBytes, systemLoad } from "../../beszel/metrics.ts";
import type { SortKey, SystemRecord } from "../../beszel/types.ts";
import { t, type Lang } from "../../host/bridge.ts";
import { clock, h, Icon, T, type VNode } from "../kit.ts";
import {
  cardClass,
  ghostIconButton,
  hairline,
  terminalInk,
  terminalLabel,
  metricHex,
  metricTextClass,
  PAL,
  pill,
  slimBar,
  statusDot,
  toneColorHex,
  toneTextHex,
} from "../theme.ts";
import type { PanelActions, PanelState } from "./types.ts";

function fleetKpiStrip(state: PanelState): VNode {
  const { lang, fleetSummary: summary } = state;
  const tile = (label: string, value: string, ink = `text-[${terminalInk()}]`) =>
    h(
      "Column",
      { tw: "grow basis-0 min-w-0 gap-1 px-3 py-2.5" },
      T(label, { tw: "font-mono text-[11px] text-textMuted truncate" }),
      T(value, { tw: `font-mono text-[18px] font-bold truncate ${ink}` }),
    );
  const rule = () => h("Box", { width: 1, fillHeight: true, background: "border" });
  return h(
    "Row",
    { tw: "w-full shrink-0 items-stretch border-b border-border" },
    tile(
      t(lang, "在线", "ONLINE"),
      state.isInitialLoading && !summary.total ? "—" : `${summary.up} / ${summary.total}`,
      summary.down ? metricTextClass(90) : summary.pending ? metricTextClass(65) : undefined,
    ),
    rule(),
    tile(
      t(lang, "平均 CPU", "AVG CPU"),
      summary.up ? `${summary.avgCpu.toFixed(1)}%` : "—",
      summary.avgCpu >= 65 ? metricTextClass(summary.avgCpu) : undefined,
    ),
    rule(),
    tile(t(lang, "带宽", "BANDWIDTH"), summary.up ? formatRate(summary.totalBandwidthBytes) : "—"),
  );
}

function historyStrip({ lang, fleetHistory }: PanelState): VNode | null {
  if (fleetHistory.length < 2) return null;
  const graph = (name: string, field: "avgCpu" | "bandwidthBytes", color: string) =>
    h(
      "Column",
      { tw: "flex-1 min-w-0 gap-1" },
      T(name, { tw: "font-mono text-[10px] font-semibold", textColor: color }),
      h("Chart", {
        type: "area",
        height: 36,
        tw: "w-full h-[36px]",
        axes: false,
        grid: false,
        legend: false,
        hover: false,
        appear: false,
        strokeWidth: 1.5,
        series: [
          {
            name,
            color,
            fill: 0.15,
            points: fleetHistory.map((sample) => ({ x: sample.ts, y: sample[field] })),
          },
        ],
      }),
    );
  const start = clock(fleetHistory[0]!.ts);
  return h(
    "Row",
    { tw: "shrink-0 w-full px-3 py-2 gap-4 border-t border-border" },
    graph(
      t(lang, `平均 CPU  /  ${start} 起`, `AVG CPU  /  SINCE ${start}`),
      "avgCpu",
      terminalInk(),
    ),
    graph(
      t(lang, `带宽  /  ${start} 起`, `BANDWIDTH  /  SINCE ${start}`),
      "bandwidthBytes",
      terminalLabel(),
    ),
  );
}

function searchBar(state: PanelState, actions: PanelActions): VNode | null {
  if (state.systems.length <= 6 && !state.searchQuery) return null;
  const label = t(state.lang, "搜索主机", "Search servers");
  return h(
    "Row",
    {
      tw: "w-full px-3 gap-2 h-[34px] items-center border-b border-border shrink-0 hover:bg-surface focus-within:bg-surface",
      focusWithin: { borderColor: terminalInk() },
    },
    Icon("search", 14, terminalInk()),
    h("TextInputBase", {
      key: "system-search",
      label,
      value: state.searchQuery,
      placeholder: `${label}…`,
      placeholderColor: "textMuted",
      tw: "flex-1 min-w-0 text-[12px] font-mono text-text h-[26px]",
      focusRingColor: terminalInk(),
      onChange: actions.onSetSearch,
    }),
    state.searchQuery
      ? ghostIconButton("close", () => actions.onSetSearch(""), {
          key: "clear-search",
          keepFocus: true,
          color: terminalInk(),
          tooltip: t(state.lang, "清空搜索", "Clear search"),
        })
      : h("Box", { width: 26, height: 26 }),
  );
}

function cardMetricCell(label: string, value: number | undefined): VNode {
  const valid = typeof value === "number" && Number.isFinite(value);
  return h(
    "Column",
    { tw: "flex-1 min-w-0 gap-1" },
    h(
      "Row",
      { tw: "items-center gap-1" },
      T(label, { tw: "text-[9.5px] font-medium text-textMuted shrink-0" }),
      h("Spacer"),
      T(valid ? `${Math.round(value)}%` : "—", {
        tw: `text-[11px] font-semibold font-mono ${metricTextClass(valid ? value : 0, valid)}`,
      }),
    ),
    slimBar(valid ? value : 0, metricHex(valid ? value : 0, PAL.green), 3.5),
  );
}

function systemCard(
  system: SystemRecord,
  lang: Lang,
  actions: PanelActions,
  selected: boolean,
): VNode {
  const info = system.info;
  const live = system.status === "up" && Boolean(info);
  const tone = statusTone(system.status);
  const bw = live ? systemBandwidthBytes(info) : null;
  const load = live ? systemLoad(info) : null;
  const hasFailedSv = live && Boolean(info?.sv && info.sv[1] > 0);

  return h(
    "ButtonBase",
    {
      key: `system-${system.id}`,
      focusRingColor: terminalInk(),
      focusRingOffset: -2,
      label: system.name,
      onClick: () => actions.onOpenDetail(system.id),
      tw: `${cardClass("p-2.5 gap-2 min-w-0 flex-col items-start cursor-pointer hover:bg-text/10 active:bg-text/15 focus-visible:bg-text/15")} ${
        selected ? "border-[#8062c6] bg-surfaceHover" : ""
      }`,
    },
    h(
      "Row",
      { tw: "items-center gap-1.5 w-full min-w-0" },
      statusDot(toneColorHex(tone), 7),
      T(system.name, { tw: "text-[12px] font-mono font-semibold truncate flex-1 min-w-0" }),
      hasFailedSv ? pill(`${info!.sv![1]}!`, PAL.red) : null,
    ),
    ...(live && info
      ? [
          h(
            "Row",
            { tw: "gap-2 w-full" },
            cardMetricCell("CPU", info.cpu),
            cardMetricCell(t(lang, "内存", "MEM"), info.mp),
            cardMetricCell(t(lang, "磁盘", "DSK"), info.dp),
          ),
          h(
            "Row",
            { tw: "items-center gap-1.5 w-full" },
            T(bw !== null ? formatRate(bw, true) : uptime(info.u, lang), {
              tw: "text-[10px] text-textMuted font-mono truncate",
            }),
            info.dt !== undefined && Number.isFinite(info.dt)
              ? T(`${Math.round(info.dt)}°C`, {
                  tw: `text-[10px] font-mono shrink-0 ${
                    info.dt >= 85 ? `text-[${toneTextHex("danger")}]` : "text-textMuted"
                  }`,
                })
              : null,
            h("Spacer"),
            T(load ? `L ${load[0].toFixed(2)}` : bw !== null ? uptime(info.u, lang) : "", {
              tw: "text-[10px] text-textMuted font-mono shrink-0",
            }),
          ),
        ]
      : [
          h(
            "Column",
            { tw: "items-start gap-1 py-1.5 w-full min-w-0" },
            T(statusWord(system.status, lang), {
              tw: `text-[11.5px] font-medium text-[${toneTextHex(tone)}]`,
            }),
            T(system.host || info?.h || "—", { tw: "text-[10px] text-textMuted truncate" }),
          ),
        ]),
  );
}

function tableHeaderCell(
  label: string,
  sortKey: SortKey,
  state: PanelState,
  actions: PanelActions,
  widthClass: string,
  alignEnd = true,
): VNode {
  const active = state.sortKey === sortKey;
  const arrow = active ? (state.sortDesc ? " ↓" : " ↑") : "";
  return h(
    "ButtonBase",
    {
      label: `${label}${arrow}`,
      focusRingColor: terminalInk(),
      focusRingOffset: -2,
      onClick: () => actions.onSetSort(sortKey),
      tw: `${widthClass} cursor-pointer h-[28px] items-center hover:bg-text/10 active:bg-text/15 focus-visible:bg-text/15 ${
        alignEnd ? "justify-end" : "justify-start"
      }`,
    },
    T(`${label}${arrow}`, {
      tw: `text-[11px] font-mono ${active ? "font-bold" : "font-medium"}`,
      textColor: terminalLabel(),
    }),
  );
}

function tableHeader(state: PanelState, actions: PanelActions): VNode {
  const { lang } = state;
  return h(
    "Row",
    { tw: "items-center gap-2 px-3 w-full shrink-0 bg-surface border-b border-border" },
    tableHeaderCell(t(lang, "主机", "HOST"), "name", state, actions, "flex-1 min-w-0", false),
    tableHeaderCell("CPU", "cpu", state, actions, "w-[54px] shrink-0"),
    tableHeaderCell(t(lang, "内存", "MEM"), "mem", state, actions, "w-[54px] shrink-0"),
    tableHeaderCell(t(lang, "磁盘", "DSK"), "disk", state, actions, "w-[54px] shrink-0"),
    tableHeaderCell(t(lang, "网速", "NET"), "net", state, actions, "w-[76px] shrink-0"),
  );
}

function systemTable(state: PanelState, actions: PanelActions): VNode {
  const { lang, sortedSystems: list, selectedSystem } = state;
  return h(
    "Column",
    { tw: "w-full" },
    ...list.flatMap((system) => {
      const info = system.info;
      const live = system.status === "up" && Boolean(info);
      const tone = statusTone(system.status);
      const bw = live ? systemBandwidthBytes(info) : null;
      const critical = system.status === "down" || (live && Boolean(info) && peakUsage(info) >= 90);
      return [
        h(
          "ButtonBase",
          {
            key: `system-${system.id}`,
            focusRingColor: terminalInk(),
            focusRingOffset: -2,
            label: system.name,
            onClick: () => actions.onOpenDetail(system.id),
            tw: `flex-row items-center gap-2 px-3 h-[32px] w-full min-w-0 cursor-pointer hover:bg-text/10 active:bg-text/15 focus-visible:bg-text/15 ${selectedSystem?.id === system.id ? "bg-[#8062c628]" : critical ? "bg-[#ef444413]" : ""}`,
          },
          statusDot(toneColorHex(tone), 6),
          T(system.name, {
            tw: "flex-1 min-w-0 text-[12px] font-mono font-semibold truncate",
            textColor: terminalInk(),
          }),
          ...[info?.cpu, info?.mp, info?.dp].map((value) => {
            const valid = live && value !== undefined && Number.isFinite(value);
            return T(valid ? `${Math.round(value)}%` : "—", {
              tw: `w-[54px] text-right font-mono text-[12px] font-medium shrink-0 truncate ${metricTextClass(valid ? value : 0, valid)}`,
            });
          }),
          T(live ? formatRate(bw, true) : statusWord(system.status, lang), {
            tw: "w-[76px] text-right font-mono text-[11px] shrink-0 truncate",
            textColor: live ? "text" : toneTextHex(tone),
          }),
        ),
        hairline(),
      ];
    }),
  );
}

export function fleetListPane(state: PanelState, actions: PanelActions): VNode {
  const {
    lang,
    isWide,
    isStandaloneWindow,
    viewportWidth,
    currentLayout,
    sortedSystems: sorted,
    selectedSystem,
  } = state;
  const cardColumns = !isWide && isStandaloneWindow ? (viewportWidth >= 680 ? 3 : 2) : 2;
  const listContent = sorted.length
    ? currentLayout === "cards"
      ? h(
          "Grid",
          { columns: cardColumns, gap: 4, tw: "w-full" },
          ...sorted.map((system) =>
            systemCard(system, lang, actions, selectedSystem?.id === system.id),
          ),
        )
      : systemTable(state, actions)
    : h(
        "Column",
        { tw: `${cardClass("p-4 items-center")} w-full` },
        T(
          state.systems.length
            ? t(lang, "无匹配主机", "No matching servers")
            : state.isInitialLoading
              ? t(lang, "加载中…", "Loading…")
              : t(lang, "暂无主机", "No servers yet"),
          { tw: "text-[11.5px] text-textMuted" },
        ),
      );

  return h(
    "Column",
    {
      ...(isWide ? { fillHeight: true } : {}),
      tw: isWide ? "w-[440px] shrink-0 min-h-0" : "flex-1 min-w-0 min-h-0",
    },
    fleetKpiStrip(state),
    searchBar(state, actions),
    currentLayout === "table" ? tableHeader(state, actions) : null,
    h(
      "Scroll",
      { tw: "flex-1 min-h-0" },
      h("Column", { tw: currentLayout === "cards" ? "p-1" : "w-full" }, listContent),
    ),
    historyStrip(state),
  );
}
