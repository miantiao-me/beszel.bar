import assert from "node:assert/strict";
import { test, vi } from "vite-plus/test";
import { host } from "./helpers.ts";

test("repaints a cached panel on a theme change without a data refresh", async () => {
  host();
  const media = new EventTarget();
  Object.assign(media, { matches: false });
  vi.stubGlobal("matchMedia", () => media);
  try {
    const dashboard = (await import("../src/index.ts")).default;
    const env = { inputs: { lang: "en" } };
    assert.equal(dashboard.render(env).panel?.props?.theme, "white");
    Object.assign(media, { matches: true });
    media.dispatchEvent(new Event("change"));
    assert.equal(dashboard.render(env).panel?.props?.theme, "vantablack");
  } finally {
    vi.unstubAllGlobals();
  }
});
