import type { SortKey } from "../../beszel/types.ts";
import { t } from "../../host/bridge.ts";
import { clock, h, Icon, T, type VNode } from "../kit.ts";
import { ghostIconButton, terminalInk, terminalBar, hairline } from "../theme.ts";
import type { PanelActions, PanelState } from "./types.ts";

function sortMenuButton(state: PanelState, actions: PanelActions): VNode {
  const { lang, sortKey, sortDesc } = state;
  const dir = sortDesc ? " ↓" : " ↑";
  const choices: { value: SortKey; label: string }[] = [
    { value: "severity", label: t(lang, "状态优先", "State") },
    { value: "cpu", label: "CPU" },
    { value: "mem", label: t(lang, "内存", "Memory") },
    { value: "disk", label: t(lang, "磁盘", "Disk") },
    { value: "net", label: t(lang, "网速", "Network") },
    { value: "name", label: t(lang, "名称", "Name") },
  ];
  const shortLabel: Record<SortKey, string> = {
    severity: t(lang, "状态", "State"),
    cpu: `CPU${dir}`,
    mem: `${t(lang, "内存", "MEM")}${dir}`,
    disk: `${t(lang, "磁盘", "DSK")}${dir}`,
    net: `${t(lang, "网速", "Net")}${dir}`,
    name: `${t(lang, "名称", "Name")}${dir}`,
  };
  const label = t(lang, "排序方式", "Sort servers");
  return h(
    "ButtonBase",
    {
      key: "sort-menu",
      label: `${label} · ${shortLabel[sortKey]}`,
      tooltip: label,
      focusRingColor: terminalInk(),
      width: 78,
      height: 26,
      tw: "gap-1 border border-border bg-background cursor-pointer hover:bg-surfaceHover active:bg-surfacePressed focus-visible:bg-surfacePressed",
      popoverMenuButton: choices.map((choice) => ({
        label:
          choice.value === sortKey && choice.value !== "severity"
            ? `${choice.label}${dir}`
            : choice.label,
        radio: true,
        checked: sortKey === choice.value,
        onClick: () => actions.onSetSort(choice.value),
      })),
    },
    Icon("sort", 14, terminalInk()),
    T(shortLabel[sortKey], { tw: "font-mono text-[11px] font-semibold", textColor: terminalInk() }),
  );
}

export function topHeader(
  state: PanelState,
  actions: PanelActions,
  alertsBadge?: { show: boolean; count: number },
): VNode {
  const { lang, currentLayout } = state;
  const showSortMenu = currentLayout === "cards" && state.systems.length > 1;
  const hasBgError = Boolean(state.errorKind && state.systems.length > 0);
  const badgeText = hasBgError
    ? t(lang, "更新失败", "Sync error")
    : state.stale
      ? t(lang, `过期 · ${clock(state.updatedAt)}`, `Stale · ${clock(state.updatedAt)}`)
      : state.isInitialLoading
        ? t(lang, "连接中", "Syncing")
        : "";

  const stamp = state.updatedAt
    ? new Date(state.updatedAt).toLocaleTimeString("zh-CN", { hour12: false })
    : "";
  const openButton =
    state.configured && state.serverUrl
      ? ghostIconButton("external", () => actions.onOpenBeszel(), {
          key: "header-open",
          color: alertsBadge ? terminalInk() : "#ffffff",
          tooltip: t(lang, "打开 Beszel", "Open Beszel"),
        })
      : null;
  const title = h(
    "Row",
    { tw: "items-center w-full shrink-0 px-3 h-[28px] gap-2", background: terminalBar },
    T(t(lang, "BESZEL  /  主机监控", "BESZEL  /  SYSTEMS"), {
      tw: "font-mono font-bold text-[12px] text-[#ffffff] flex-1 truncate",
    }),
    T(badgeText || stamp, { tw: "font-mono text-[12px] font-semibold text-[#ffffff] shrink-0" }),
    !alertsBadge ? openButton : null,
  );
  if (!alertsBadge) return title;
  const count = (n: number) => String(n).padStart(2, "0");
  return h(
    "Column",
    { tw: "w-full shrink-0" },
    title,
    h(
      "Row",
      { tw: "w-full items-center px-2 py-1 gap-1 bg-surface" },
      T(t(lang, `全部 ${count(state.systems.length)}`, `ALL ${count(state.systems.length)}`), {
        tw: "font-mono text-[11px] font-bold px-2 py-1 bg-surfacePressed shrink-0",
      }),
      alertsBadge.show
        ? h(
            "ButtonBase",
            {
              key: "header-alerts",
              focusRingColor: terminalInk(),
              label: t(lang, "告警", "Alerts"),
              tw: "px-2 py-1 cursor-pointer hover:bg-text/10 active:bg-text/15 focus-visible:bg-text/15 shrink-0",
              onClick: () => actions.onSetView("alerts"),
            },
            T(t(lang, `告警 ${count(alertsBadge.count)}`, `ALERTS ${count(alertsBadge.count)}`), {
              tw: `font-mono text-[11px] font-semibold ${alertsBadge.count ? "text-danger" : "text-textMuted"}`,
            }),
          )
        : null,
      h("Spacer"),
      showSortMenu ? sortMenuButton(state, actions) : null,
      state.systems.length > 0
        ? ghostIconButton(currentLayout === "cards" ? "list" : "grid", actions.onToggleLayout, {
            key: "toggle-layout",
            color: terminalInk(),
            tooltip:
              currentLayout === "cards"
                ? t(lang, "表格视图", "Table view")
                : t(lang, "卡片视图", "Card view"),
          })
        : null,
      state.configured
        ? ghostIconButton("refresh", actions.onRefresh, {
            key: "header-refresh",
            color: terminalInk(),
            tooltip: state.updatedAt
              ? t(lang, `刷新 · ${clock(state.updatedAt)}`, `Refresh · ${clock(state.updatedAt)}`)
              : t(lang, "刷新", "Refresh"),
            disabled: state.refreshing,
            spinning: state.refreshing,
          })
        : null,
      openButton,
    ),
    hairline(),
  );
}
