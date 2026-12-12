import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const app = fs.readFileSync("scripts/app-main.js", "utf8");
const html = fs.readFileSync("index.html", "utf8");
const styles = fs.readFileSync("styles/jc-global.css", "utf8");

test("bare dashboard route defers role landing selection until the profile is loaded", () => {
  assert.match(app, /const requestedPanel = slashAt === -1 \? null : h\.slice\(slashAt \+ 1\)/);
  assert.match(app, /setPanel\(requestedPanel \|\| jcRoleLandingPanel\(role\)\)/);
  assert.match(app, /return jcIsPanelAllowed\(preferred\) \? preferred : "overview"/);
});

test("workspace landing defaults use existing role-specific panels", () => {
  const expected = {
    admin: "adminoverview", student: "myid", attendee: "myid", lawyer: "cases",
    teacher: "courses", client: "mycase", coordinator: "batches", moderator: "modqueue", staff: "batches",
  };
  for (const [role, panel] of Object.entries(expected)) {
    assert.match(app, new RegExp(`${role}:\\s*"${panel}"`), `${role} should land on ${panel}`);
  }
});

test("explicit dashboard deep links and UI authorization fallback remain intact", () => {
  assert.match(app, /const requestedPanel = slashAt === -1 \? null : h\.slice\(slashAt \+ 1\)/);
  assert.match(app, /const target = \(known && jcIsPanelAllowed\(name\)\) \? name : "overview"/);
  assert.match(app, /if \(role === "admin"\) return true/);
  assert.match(app, /PENDING_GATED_PANELS\[role\]/);
});

test("global shell retains its navigation, mobile drawer controls and key portal routes", () => {
  assert.match(html, /id="app-navigation"/);
  assert.match(html, /onclick="openAppNav\(\)"[\s\S]*aria-controls="app-nav"[\s\S]*aria-expanded="false"/);
  assert.match(html, /data-panel="jlscportal"/);
  assert.match(html, /data-panel="jlscaccounts"/);
  assert.match(styles, /@media \(max-width: 980px\)[\s\S]*#app-nav/);
  assert.match(styles, /#app-navigation \.side-link\.active::before/);
});
