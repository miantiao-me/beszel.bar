import assert from "node:assert/strict";
import { test, vi } from "vite-plus/test";
import { host, nodes, settled } from "./helpers.ts";

test("repaints a cached panel consistently across light -> dark -> light and unbinds on stop", async () => {
  host();
  const media = new EventTarget();
  const removeSpy = vi.spyOn(media, "removeEventListener");
  Object.assign(media, { matches: false });
  vi.stubGlobal("matchMedia", () => media);
  Object.assign($metrix, { secret: () => "fixture" });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    const path = url instanceof Request ? url.url : url.toString();
    if (path.includes("auth-with-password")) return Response.json({ token: "fixture" });
    if (path.includes("alerts")) return Response.json({ items: [] });
    return Response.json({
      items: [
        { id: "s1", name: "warn-node", status: "up", info: { cpu: 72, mp: 40, dp: 20 } },
        { id: "s2", name: "pending-node", status: "pending" },
      ],
    });
  });

  try {
    const dashboard = (await import("../src/index.ts")).default;
    const env = { inputs: { lang: "en", server: "https://theme.invalid" } };
    await dashboard.scheduled(env);
    await settled();

    const light1 = dashboard.render(env).panel;
    assert.equal(light1?.props?.theme, "white");
    const lightJson = JSON.stringify(light1);
    // Light theme warning/status text uses high-contrast amber instead of low-contrast #eab308.
    assert.doesNotMatch(lightJson, /text-\[#eab308\]/);
    assert.doesNotMatch(lightJson, /text-\[#3db866\]/);

    Object.assign(media, { matches: true });
    media.dispatchEvent(new Event("change"));
    const dark = dashboard.render(env).panel;
    assert.equal(dark?.props?.theme, "vantablack");
    assert.notEqual(JSON.stringify(dark), lightJson);

    Object.assign(media, { matches: false });
    media.dispatchEvent(new Event("change"));
    const light2 = dashboard.render(env).panel;
    assert.equal(light2?.props?.theme, "white");
    assert.equal(JSON.stringify(light2), lightJson);
    assert.ok(nodes(light2).length > 5);

    await dashboard.event("lifecycle", { type: "stop" });
    assert.ok(removeSpy.mock.calls.some(([type]) => type === "change"));
  } finally {
    vi.unstubAllGlobals();
  }
});
