/* Landesfarben: aus den Spieldateien (common/country_definitions/*.txt) lesen und daraus Designfarben ableiten.
   Formate im Spiel: color = { r g b } | color = rgb { r g b } | color = hsv { h s v } (0..1) | color = hsv360 { h s v }.
   Reine Funktionen (unter Node testbar). */
(function (root) {
  "use strict";

  const TAG = /^[A-Z][A-Z0-9]{2}$/;

  function hsvToRgb(h, s, v) {
    const i = Math.floor(h * 6), f = h * 6 - i;
    const p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
    const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][((i % 6) + 6) % 6];
    return [r, g, b].map(x => Math.round(Math.max(0, Math.min(1, x)) * 255));
  }

  function toRgb(kind, nums) {
    if (nums.length < 3 || nums.some(n => !Number.isFinite(n))) return null;
    const [a, b, c] = nums;
    if (kind === "hsv") return hsvToRgb(a, b, c);
    if (kind === "hsv360") return hsvToRgb(a / 360, b / 100, c / 100);
    // rgb: 0..255, selten auch 0..1
    if (a <= 1 && b <= 1 && c <= 1 && [a, b, c].some(x => !Number.isInteger(x))) return [a, b, c].map(x => Math.round(x * 255));
    return [a, b, c].map(x => Math.round(Math.max(0, Math.min(255, x))));
  }

  /** Liest alle "TAG = { ... color = ... }" aus einem country_definitions-Text. */
  function parseCountryColors(text) {
    // Kommentare entfernen, aber nicht innerhalb von Zeichenketten
    const src = text.replace(/"(?:\\.|[^"\\])*"|#[^\n]*/g, m => (m[0] === '"' ? m : ""));
    const out = {};
    const head = /(?:^|\s)([A-Z][A-Z0-9]{2})\s*=\s*\{/g;
    let m;
    while ((m = head.exec(src))) {
      // Block mit Klammerzaehlung abgrenzen
      let i = head.lastIndex, depth = 1;
      while (i < src.length && depth) {
        if (src[i] === "{") depth++;
        else if (src[i] === "}") depth--;
        i++;
      }
      const body = src.slice(head.lastIndex, i - 1);
      head.lastIndex = i;
      // nur die oberste Ebene des Blocks nach "color" durchsuchen
      let top = "", d = 0;
      for (const ch of body) {
        if (ch === "{") d++;
        if (d <= 1) top += ch;
        if (ch === "}") d--;
      }
      const c = /(?:^|\s)color\s*=\s*(rgb|hsv360|hsv)?\s*\{([^}]*)\}/.exec(top);
      if (!c) continue;
      const rgb = toRgb(c[1] || "rgb", c[2].trim().split(/\s+/).map(Number));
      if (rgb && TAG.test(m[1])) out[m[1]] = rgb;
    }
    return out;
  }

  // ---- Farbmathematik fuer das Design ----
  function rgbToHsl([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h / 6, s, l];
  }
  function hslToRgb([h, s, l]) {
    if (!s) return [l, l, l].map(x => Math.round(x * 255));
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map(x => Math.round(x * 255));
  }
  const css = rgb => "rgb(" + rgb.join(" ") + ")";
  function luminance(rgb) {
    const [r, g, b] = rgb.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  /**
   * Leitet aus einer Landesfarbe lesbare Designfarben ab (Helligkeit begrenzt, damit dunkle/helle Landesfarben funktionieren).
   * main: Knoepfe/aktive Reiter, light: Akzenttext/Linien auf dunklem Grund, dark: getoente Flaechen, ink: Schrift auf main.
   */
  function themeFrom(rgb) {
    const [h, s0] = rgbToHsl(rgb);
    const s = Math.min(s0, 0.6); // Saettigung begrenzen: kraeftige Landesfarben bleiben angenehm
    const main = hslToRgb([h, Math.max(s, 0.25), 0.46]);
    const light = hslToRgb([h, Math.max(s, 0.35), 0.72]);
    const dark = hslToRgb([h, Math.min(s, 0.45), 0.16]);
    const ink = luminance(main) > 0.28 ? [32, 22, 12] : [250, 244, 230];
    // Zweitfarbe: neutral (Zinn/Elfenbein), nur ein Hauch des Landes-Farbtons, damit es ruhig bleibt
    const neutral = hslToRgb([h, 0.08, 0.68]);
    const neutralLight = hslToRgb([h, 0.12, 0.86]);
    const neutralDark = hslToRgb([h, 0.06, 0.34]);
    return { main: css(main), light: css(light), dark: css(dark), ink: css(ink), raw: css(rgb),
      neutral: css(neutral), "neutral-light": css(neutralLight), "neutral-dark": css(neutralDark) };
  }

  const api = { parseCountryColors, themeFrom, hsvToRgb };
  root.V3 = root.V3 || {};
  root.V3.colors = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
