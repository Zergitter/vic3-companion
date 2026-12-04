const test = require("node:test");
const assert = require("node:assert/strict");
const c = require("../src/js/colors.js");

const TEXT = `
# Kommentar mit USA = { color = { 1 2 3 } }
USA = {
	color = { 30 70 160 }
	country_type = recognized
	cultures = { yankee dixie }
	dynamic_country_name = { color = { 9 9 9 } }
}
PRU = { color = rgb { 50 60 70 } tier = kingdom }
GBR = {
	color = hsv { 0 1 1 }
}
FRA = { color = hsv360 { 240 100 50 } }
XYZ = { tier = city_state }
`;

test("Landesfarben aus country_definitions: rgb, rgb{}, hsv, hsv360, Kommentare, verschachtelt", () => {
  const m = c.parseCountryColors(TEXT);
  assert.deepEqual(m.USA, [30, 70, 160]);
  assert.deepEqual(m.PRU, [50, 60, 70]);
  assert.deepEqual(m.GBR, [255, 0, 0]);
  assert.deepEqual(m.FRA, [0, 0, 128]);
  assert.equal(m.XYZ, undefined);
});

test("Designfarben bleiben lesbar, auch bei sehr dunkler oder heller Landesfarbe", () => {
  for (const rgb of [[0, 0, 0], [255, 255, 255], [30, 70, 160], [250, 230, 20]]) {
    const t = c.themeFrom(rgb);
    assert.match(t.main, /^rgb\(\d+ \d+ \d+\)$/);
    assert.ok(t.ink === "rgb(32 22 12)" || t.ink === "rgb(250 244 230)");
  }
});
