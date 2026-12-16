import { clamp } from "es-toolkit";
import { ref } from "vue";
import { ICON_NAMES } from "./icons.ts";
import { h, T, type Child, type IconName, type Tone, type VNode } from "./kit.ts";

type MediaList = {
  matches: boolean;
  addEventListener?: (type: "change", handler: () => void) => void;
  removeEventListener?: (type: "change", handler: () => void) => void;
};

const queryMedia = (query: string): MediaList | undefined =>
  (globalThis as { matchMedia?: (q: string) => MediaList }).matchMedia?.(query);

const appearance = queryMedia("(prefers-color-scheme: dark)");
const rawMotion = queryMedia("(prefers-reduced-motion: reduce)");
// Ignore shared mock objects returned for all matchMedia queries in tests.
const motion = rawMotion && rawMotion !== appearance ? rawMotion : undefined;

const dark = ref(appearance?.matches ?? false);
const reducedMotion = ref(motion?.matches ?? false);

const onAppearanceChange = () => {
  dark.value = appearance?.matches ?? false;
  $metrix.invalidate();
};
const onMotionChange = () => {
  reducedMotion.value = motion?.matches ?? false;
  $metrix.invalidate();
};

let mediaBound = false;
export function bindAppearance(): void {
  if (mediaBound) return;
  mediaBound = true;
  appearance?.addEventListener?.("change", onAppearanceChange);
  motion?.addEventListener?.("change", onMotionChange);
}
export function unbindAppearance(): void {
  if (!mediaBound) return;
  mediaBound = false;
  appearance?.removeEventListener?.("change", onAppearanceChange);
  motion?.removeEventListener?.("change", onMotionChange);
}
bindAppearance();

export const darkPanel = () => dark.value;
export const prefersReducedMotion = () => reducedMotion.value;
export const terminalBar = "#6549a9";
export const terminalInk = () => (darkPanel() ? "#bda7ff" : "#6344ac");
export const terminalLabel = () => (darkPanel() ? "#63dcb3" : "#067658");

/** Aligned with henrygd/beszel internal/site/src/index.css & systems-table-columns.tsx. */
export const PAL = {
  indigo: "#8062c6", // --chart-1: CPU, Disk Read, primary accent
  emerald: "#2eb88a", // --chart-2: Memory, Network Received
  orange: "#e88c30", // --chart-3: Disk Write
  purple: "#af57db", // --chart-4: Disk Usage
  rose: "#e23670", // --chart-5: Network Sent
  green: "#3db866", // Up / Good (< 65%)
  yellow: "#eab308", // Pending / Warn (65%-89%)
  red: "#ef4444", // Down / Crit (>= 90%)
  muted: "#71717a", // Paused / Muted
} as const;

export function cardClass(extra = ""): string {
  return `bg-surface border border-border ${extra}`.trim();
}

export function metricHex(value: number, normalHex: string = PAL.green): string {
  if (value >= 90) return PAL.red;
  if (value >= 65) return PAL.yellow;
  return normalHex;
}

/** Normal readings stay primary text color; warning/danger tints align with Beszel (65% / 90%). */
export function metricTextClass(value: number, active = true): string {
  if (!active || !Number.isFinite(value)) return "text-textMuted";
  if (value >= 90) return darkPanel() ? "text-[#ff7676]" : "text-[#bf2424]";
  if (value >= 65) return darkPanel() ? "text-[#eab308]" : "text-[#9a5b00]";
  return "text-text";
}

export function toneColorHex(tone: Tone): string {
  if (tone === "danger") return PAL.red;
  if (tone === "warning") return PAL.yellow;
  if (tone === "success") return PAL.green;
  if (tone === "accent") return PAL.indigo;
  return PAL.muted;
}

/** Accessible text color (≥4.5:1 on white in light theme, bright in dark theme). */
export function toneTextHex(tone: Tone): string {
  const isDark = darkPanel();
  if (tone === "danger") return isDark ? "#ff7676" : "#bf2424";
  if (tone === "warning") return isDark ? "#eab308" : "#9a5b00";
  if (tone === "success") return isDark ? "#3db866" : "#15803d";
  if (tone === "accent") return isDark ? "#bda7ff" : "#6344ac";
  return isDark ? "#a1a1aa" : "#52525b";
}

export function statusDot(hex: string, size = 7): VNode {
  return h("Box", {
    width: size,
    height: size,
    radius: size / 2,
    background: hex,
    tw: "shrink-0",
  });
}

export function hairline(): VNode {
  return h("Box", { tw: "w-full h-px bg-border shrink-0" });
}

export function slimBar(percent: number, colorHex: string, height = 4): VNode {
  const clamped = clamp(Number.isFinite(percent) ? percent : 0, 0, 100);
  return h(
    "Box",
    { height, fillWidth: true, background: "border" },
    clamped > 0
      ? h("Box", {
          absolute: true,
          top: 0,
          left: 0,
          height,
          widthPercent: Math.max(2, clamped),
          background: colorHex,
        })
      : null,
  );
}

export function ghostIconButton(
  name: IconName,
  action: (() => void) | { label: string; onClick: () => void; danger: boolean }[],
  options: {
    key?: string;
    tooltip: string;
    disabled?: boolean;
    active?: boolean;
    spinning?: boolean;
    size?: number;
    iconSize?: number;
    keepFocus?: boolean;
    color?: string;
  },
): VNode {
  const size = options.size ?? 26;
  const iconSize = options.iconSize ?? 14;
  return h(
    "ButtonBase",
    {
      ...(options.key ? { key: options.key } : {}),
      width: size,
      height: size,
      center: true,
      focusRingColor: options.color ?? terminalInk(),
      focusRingOffset: 0,
      keepFocus: options.keepFocus ?? false,
      label: options.tooltip,
      tooltip: options.tooltip,
      disabled: options.disabled ?? false,
      tw: `shrink-0 ${options.active ? "bg-surfacePressed" : ""} ${
        options.disabled
          ? "opacity-45 cursor-default"
          : "cursor-pointer hover:bg-text/10 active:bg-text/15 focus-visible:bg-text/15"
      }`,
      ...(options.disabled
        ? {}
        : typeof action === "function"
          ? { onClick: action }
          : { popoverMenuButton: action }),
    },
    h("Icon", {
      name: ICON_NAMES[name],
      width: iconSize,
      height: iconSize,
      textColor: options.color ?? (options.active ? "text" : "textMuted"),
      ...(options.spinning && !reducedMotion.value
        ? {
            keyframes: {
              duration: 900,
              repeat: -1,
              ease: "linear",
              frames: [
                { at: 0, rotate: 0 },
                { at: 1, rotate: 360 },
              ],
            },
          }
        : {}),
    }),
  );
}

function pillTextHex(hex: string): string {
  if (darkPanel()) return hex;
  if (hex === PAL.yellow) return "#9a5b00";
  if (hex === PAL.green) return "#15803d";
  if (hex === PAL.red) return "#bf2424";
  if (hex === PAL.indigo) return "#6344ac";
  if (hex === PAL.muted) return "#52525b";
  return hex;
}

export function pill(text: string, hex: string, extra = ""): VNode {
  return T(text, {
    tw: `text-[10px] font-semibold px-1.5 py-0.5 shrink-0 text-[${pillTextHex(hex)}] bg-[${hex}1c] ${extra}`.trim(),
  });
}

export function sectionHeading(title: string, trailing?: Child): VNode {
  return h(
    "Row",
    { tw: "items-center gap-2 w-full px-0.5 pt-1" },
    T(title, { tw: "text-[11px] font-semibold text-textMuted grow truncate" }),
    trailing ?? null,
  );
}
