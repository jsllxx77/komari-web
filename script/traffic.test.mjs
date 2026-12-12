import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";

const bundle = await build({
  entryPoints: ["src/lib/traffic.ts"], bundle: true, format: "esm", write: false,
});
const { cyclePayload, trafficRequest } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64")
);
const form = { mode: "monthly", day: "31", interval: "10", zone: "Asia/Shanghai", preserve: true };

test("monthly reset uses server accounting without changing billing or quota", () => {
  assert.deepEqual(cyclePayload(form), {
    mode: "monthly", reset_day: 31, interval_days: 30, timezone: "Asia/Shanghai",
    preserve_current_usage: true,
  });
  for (const day of ["", "0", "32", "1.5", "x"]) assert.equal(cyclePayload({ ...form, day }), null);
  assert.equal(cyclePayload({ ...form, zone: "bad/timezone" }), null);
  assert.equal(cyclePayload({ ...form, preserve: false }).preserve_current_usage, undefined);
});

test("only fixed intervals submit an anchor, Agent mode never carries offsets", () => {
  const fixed = { ...form, mode: "fixed_days", anchor: "2026-12-10" };
  assert.equal(cyclePayload(fixed).anchor_date, fixed.anchor);
  assert.equal(cyclePayload({ ...fixed, anchor: "" }), null);
  assert.equal(cyclePayload({ ...fixed, interval: "0" }), null);
  assert.equal(cyclePayload({ ...fixed, mode: "manual" }).anchor_date, undefined);
  assert.equal(cyclePayload({ ...fixed, mode: "agent" }).preserve_current_usage, undefined);
});

test("admin traffic endpoint validates reads and rejects unsuccessful writes", async (t) => {
  const record = { uuid: "node", ...cyclePayload(form), effective_up: 1, effective_down: 0 };
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ status: "success", data: record }));
  assert.deepEqual(await trafficRequest("node", ""), record);
  await assert.rejects(trafficRequest("other", ""), /Invalid/);
  await trafficRequest("node", "config", cyclePayload(form));
  const [url, init] = fetch.mock.calls[2].arguments;
  assert.equal(url, "/api/admin/client/node/traffic/config");
  assert.equal(init.method, "POST");
  assert.deepEqual(JSON.parse(init.body), cyclePayload(form));
  fetch.mock.mockImplementation(async () => Response.json({ status: "error", message: "denied" }));
  await assert.rejects(trafficRequest("node", "reset"), /denied/);
  fetch.mock.mockImplementation(async () => new Response("login", { status: 401 }));
  await assert.rejects(trafficRequest("node", "calibrate", { target_total: 0 }), /401/);
});
