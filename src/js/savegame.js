/* Spielstand-Leser (experimentell).
   Liest Victoria-3-Spielstaende direkt im Browser:
   - normale Spielstaende (binaer kodiert, ZIP) – ohne Token-Tabelle, siehe "Binaerformat" unten
   - Klartext-Spielstaende (Debug-Modus) und mit Rakaly umgewandelte ("melted") Spielstaende

   Aufbau einer .v3-Datei (laut Victoria3-Tools-Dokumentation, geprueft dort an 1.13.11):
     24 Byte Kopfzeile "SAV" + 4 Hex Flags + 8 Hex Spielstand-ID + 8 Hex Meta-Groesse + "\n"
     Autosaves (Flags 0103): danach ein roher Meta-Block der angegebenen Groesse, dann die ZIP.
     Manuelle Saves (Flags 0105): direkt die ZIP mit "gamestate" und "meta".
     Bit 0 der Flags = binaer kodiert. Melted (0100): Klartext ohne ZIP.

   NICHT gegen echte 1.15-Spielstaende geprueft. Deshalb tolerant aufgebaut und mit Diagnose. */
(function (root) {
  "use strict";

  const SECTIONS = {
    meta_data: null, // alles behalten
    player_manager: ["country"],
    country_manager: ["definition"],
    states: ["country", "owner", "infrastructure", "infrastructure_usage", "trade_capacity", "trade_capacity_usage"],
    technology: ["country", "acquired_technologies", "researched_technologies"],
    building_manager: ["building", "state", "levels", "level", "production_methods", "input_goods", "output_goods", "staffing", "throughput",
      "goods_sales", "goods_cost", "profit_after_reserves", "cash_reserves", "input_goods_shortage"],
  };

  // ---------- Container (Kopfzeile + ZIP) ----------
  function u16(b, o) { return b[o] | (b[o + 1] << 8); }
  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }

  function readHeader(bytes) {
    if (bytes.length < 8 || bytes[0] !== 0x53 || bytes[1] !== 0x41 || bytes[2] !== 0x56) return null;
    let nl = bytes.indexOf(10);
    if (nl < 0 || nl > 64) nl = 23;
    const line = new TextDecoder("latin1").decode(bytes.subarray(0, nl));
    const flags = parseInt(line.slice(3, 7), 16);
    const metaSize = line.length >= 23 ? parseInt(line.slice(15, 23), 16) : 0;
    return { flags: Number.isFinite(flags) ? flags : 0, metaSize: Number.isFinite(metaSize) ? metaSize : 0, length: nl + 1 };
  }

  function isZipAt(bytes, i) {
    return i >= 0 && i + 4 <= bytes.length && bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 3 && bytes[i + 3] === 4;
  }

  function findZipStart(bytes, header) {
    if (header) {
      if (isZipAt(bytes, header.length)) return header.length;
      if (isZipAt(bytes, header.length + header.metaSize)) return header.length + header.metaSize;
    }
    const limit = Math.min(bytes.length - 4, 1 << 20);
    for (let i = 0; i <= limit; i++) if (isZipAt(bytes, i)) return i;
    return -1;
  }

  /** Liefert {name, method, data(komprimiert)} fuer alle Eintraege einer ZIP ab Offset `start`. */
  function zipEntries(bytes, start) {
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(start, bytes.length - 65557); i--) {
      if (u32(bytes, i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("zip");
    const count = u16(bytes, eocd + 10);
    let p = start + u32(bytes, eocd + 16);
    const entries = [];
    for (let k = 0; k < count; k++) {
      if (u32(bytes, p) !== 0x02014b50) throw new Error("zip");
      const method = u16(bytes, p + 10);
      const csize = u32(bytes, p + 20);
      const nameLen = u16(bytes, p + 28), extraLen = u16(bytes, p + 30), commentLen = u16(bytes, p + 32);
      const local = start + u32(bytes, p + 42);
      const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
      const dataStart = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
      entries.push({ name, method, data: bytes.subarray(dataStart, dataStart + csize) });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  }

  async function inflateRaw(data) {
    const ds = new DecompressionStream("deflate-raw");
    const stream = new Blob([data]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  function looksBinary(bytes) {
    const n = Math.min(bytes.length, 8192);
    let odd = 0;
    for (let i = 0; i < n; i++) {
      const c = bytes[i];
      if (c === 0 || (c < 9) || (c > 13 && c < 32)) odd++;
    }
    return odd > n * 0.02;
  }

  /** Bytes -> {kind: "text"|"binary", body: Uint8Array} des Spielstands (gamestate). */
  async function extractBody(bytes, inflate = inflateRaw) {
    const header = readHeader(bytes);
    const zipAt = findZipStart(bytes, header);
    let body = bytes;
    if (zipAt >= 0) {
      const entries = zipEntries(bytes, zipAt);
      const entry = entries.find(e => e.name === "gamestate") || entries[0];
      if (!entry) throw new Error("zip");
      body = entry.method === 0 ? entry.data : await inflate(entry.data);
    } else if (header) {
      body = bytes.subarray(header.length);
    }
    return { kind: looksBinary(body) ? "binary" : "text", body, header };
  }

  // ---------- Paradox-Skript-Parser ----------
  /** Parser mit Filter: nur benoetigte Abschnitte werden aufgebaut, der Rest wird schnell uebersprungen. */
  function parse(text) {
    let i = 0;
    const len = text.length;
    const topKeys = new Set();

    function ws() {
      while (i < len) {
        const c = text.charCodeAt(i);
        if (c === 35) { while (i < len && text.charCodeAt(i) !== 10) i++; } // # Kommentar
        else if (c <= 32) i++;
        else break;
      }
    }
    function token() {
      ws();
      if (i >= len) return null;
      const c = text.charCodeAt(i);
      if (c === 123 || c === 125) { i++; return c === 123 ? "{" : "}"; }
      if (c === 61) { i++; return "="; }
      if (c === 34) {
        let j = i + 1;
        while (j < len && text.charCodeAt(j) !== 34) { if (text.charCodeAt(j) === 92) j++; j++; }
        const s = text.slice(i + 1, j);
        i = j + 1;
        return { s };
      }
      let j = i;
      while (j < len) {
        const d = text.charCodeAt(j);
        if (d <= 32 || d === 123 || d === 125 || d === 61 || d === 34 || d === 35) break;
        j++;
      }
      if (j === i) { i++; return { s: text[i - 1] }; }
      const s = text.slice(i, j);
      i = j;
      return { s };
    }
    function peekIs(ch) { ws(); return text[i] === ch; }
    function skipBlock() { // nach "{"
      let depth = 1;
      while (i < len && depth) {
        const c = text.charCodeAt(i);
        if (c === 34) { i++; while (i < len && text.charCodeAt(i) !== 34) { if (text.charCodeAt(i) === 92) i++; i++; } i++; continue; }
        if (c === 35) { while (i < len && text.charCodeAt(i) !== 10) i++; continue; }
        if (c === 123) depth++;
        else if (c === 125) depth--;
        i++;
      }
    }
    function put(obj, key, val) {
      if (key === "__proto__") return;
      if (!Object.hasOwn(obj, key)) obj[key] = val;
      else if (Array.isArray(obj[key]) && obj[key].__dup) obj[key].push(val);
      else { const arr = [obj[key], val]; arr.__dup = true; obj[key] = arr; }
    }
    /** Liest einen Block nach "{". keep(key, depth) entscheidet, ob ein Schluessel aufgebaut wird. */
    const MAX_DEPTH = 200; // tiefer verschachtelt ist kein echter Spielstand; Rest ueberspringen statt Stapelueberlauf
    function block(keep, depth) {
      const obj = {};
      const list = [];
      if (depth > MAX_DEPTH) { skipBlock(); return obj; }
      for (;;) {
        const tk = token();
        if (tk === null || tk === "}") break;
        if (tk === "{") { list.push(block(keep, depth + 1)); continue; }
        if (tk === "=") continue;
        if (peekIs("=") || peekIs("<") || peekIs(">") || peekIs("?")) {
          // Operator lesen (=, ?=, <=, >= ...)
          const op = token();
          if (op !== "=" && text[i] === "=") i++;
          const key = tk.s;
          const v = token();
          const wanted = keep(key, depth);
          if (v === "{") {
            if (wanted) put(obj, key, block(keep, depth + 1)); else skipBlock();
          } else if (v && v !== "}" && wanted) {
            put(obj, key, v.s);
          } else if (v === "}") break;
        } else {
          list.push(tk.s);
        }
      }
      if (list.length) obj._ = list;
      return obj;
    }

    const result = {};
    for (;;) {
      const tk = token();
      if (tk === null) break;
      if (tk === "{" ) { skipBlock(); continue; }
      if (tk === "}" || tk === "=") continue;
      const key = tk.s;
      if (!peekIs("=")) continue;
      token();
      topKeys.add(key);
      const v = token();
      if (v === "{") {
        if (Object.hasOwn(SECTIONS, key)) {
          const allowed = SECTIONS[key];
          // Tiefe 0 = Abschnitt, 1 = "database", 2 = Eintrag-ID, 3 = Felder des Eintrags
          const keep = allowed === null ? () => true
            : (k, d) => d < 2 || (d === 2 && allowed.includes(k)) || (d > 2);
          result[key] = block(keep, 0);
        } else skipBlock();
      } else if (v && typeof v === "object") {
        result[key] = v.s;
      }
    }
    result.__topKeys = [...topKeys];
    return result;
  }

  // ---------- Binaerformat ----------
  /* Kodierung (Clausewitz-Binaerformat, laut Victoria3-Tools-Doku, geprueft dort an 1.13.11):
     Folge von 2-Byte-Tokens (little endian). 0x0001 "=", 0x0003 "{", 0x0004 "}",
     0x000c i32, 0x0014 u32, 0x000d f32 (4 Byte), 0x000e bool (1 Byte), 0x000f/0x0017 Zeichenkette (u16 Laenge + Bytes),
     0x0167 Festkomma (8 Byte, /100000), 0x029c u64, 0x0317 i64 (je 8 Byte). Jede andere Zahl ist ein Token
     (Feldname oder Aufzaehlungswert). Feldnamen sind nur als Token-Nummern gespeichert, und deren Tabelle ist nicht
     oeffentlich und aendert sich mit Spielversionen.
     Deshalb erkennt dieser Leser die benoetigten Felder an ihrem INHALT: Gebaeude-, Verfahrens- und Technologienamen
     sowie Laenderkuerzel stehen als Klartext-Zeichenketten im Spielstand. */
  const BT = { EQ: 0x0001, OPEN: 0x0003, CLOSE: 0x0004, I32: 0x000c, U32: 0x0014, F32: 0x000d, BOOL: 0x000e,
    STR: 0x000f, USTR: 0x0017, FIX: 0x0167, U64: 0x029c, I64: 0x0317 };
  const TAG = /^[A-Z][A-Z0-9]{2}$/;
  // Datumskodierung im Save: Stunden seit Jahr -5000, 365-Tage-Jahre; 1836.1.1 (Spielbeginn) = 59883360
  const MONTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const HOURS_1836 = 59883360, HOURS_YEAR = 8760;

  function createBinaryReader(d) {
    const N = d.length;
    const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
    const utf8 = new TextDecoder("utf-8");
    const U = o => (o + 1 < N ? d[o] | (d[o + 1] << 8) : BT.CLOSE);
    let truncated = false; // ein Block oder Wert reicht ueber das Dateiende hinaus (Datei abgeschnitten)
    const end = o => { if (o > N) truncated = true; return o; };

    function skip(o) {
      const t = U(o);
      switch (t) {
        case BT.OPEN: {
          o += 2;
          let depth = 1;
          while (depth && o < N) {
            const k = U(o); o += 2;
            if (k === BT.OPEN) depth++;
            else if (k === BT.CLOSE) depth--;
            else if (k === BT.STR || k === BT.USTR) o += 2 + U(o);
            else if (k === BT.I32 || k === BT.U32 || k === BT.F32) o += 4;
            else if (k === BT.BOOL) o += 1;
            else if (k === BT.FIX || k === BT.U64 || k === BT.I64) o += 8;
          }
          if (depth) truncated = true;
          return end(o);
        }
        case BT.STR: case BT.USTR: return end(o + 4 + U(o + 2));
        case BT.I32: case BT.U32: case BT.F32: return end(o + 6);
        case BT.BOOL: return end(o + 3);
        case BT.FIX: case BT.U64: case BT.I64: return end(o + 10);
        default: return o + 2;
      }
    }
    /** Direkte Kinder ab Offset o (bis "}" oder end): {k: Offset Schluessel|null, v: Offset Wert, e: Ende}. */
    function children(o, end = N) {
      const out = [];
      while (o < end && U(o) !== BT.CLOSE) {
        const kEnd = skip(o);
        if (U(kEnd) === BT.EQ) {
          const v = kEnd + 2;
          const e = skip(v);
          out.push({ k: o, v, e });
          o = e;
        } else {
          out.push({ k: null, v: o, e: kEnd });
          o = kEnd;
        }
      }
      return { list: out, end: o };
    }
    const inner = v => children(v + 2).list;
    const isOpen = o => U(o) === BT.OPEN;
    const isNum = o => { const t = U(o); return t === BT.I32 || t === BT.U32; };
    const isStr = o => { const t = U(o); return t === BT.STR || t === BT.USTR; };
    function str(o) { return utf8.decode(d.subarray(o + 4, o + 4 + U(o + 2))); }
    function num(o) {
      if (o + 6 > N) { truncated = true; return 0; }
      return U(o) === BT.U32 ? dv.getUint32(o + 2, true) : dv.getInt32(o + 2, true);
    }
    function key(o) { return isNum(o) ? num(o) : isStr(o) ? str(o) : "#" + U(o).toString(16); }
    function bool(o) { return U(o) === BT.BOOL && o + 3 <= N ? d[o + 2] !== 0 : null; }
    function fix(o) { return U(o) === BT.FIX && o + 10 <= N ? Number(dv.getBigInt64(o + 2, true)) / 100000 : null; }
    /** Liste von Zeichenketten { "a" "b" } oder null. */
    function strList(v) {
      if (!isOpen(v)) return null;
      const items = inner(v);
      if (!items.length || items.some(c => c.k !== null || !isStr(c.v))) return null;
      return items.map(c => str(c.v));
    }
    return { N, U, skip, children, inner, isOpen, isNum, isStr, str, num, key, bool, fix, strList, get truncated() { return truncated; } };
  }

  /** Datumswert: Stunden seit Jahr -5000, 365-Tage-Jahre (1836.1.1 = 59883360). */
  function decodeDate(h) {
    const days = Math.floor(h / 24);
    const year = Math.floor(days / 365) - 5000;
    let doy = days % 365, m = 0;
    while (doy >= MONTHS[m]) { doy -= MONTHS[m]; m++; }
    return year + "." + (m + 1) + "." + (doy + 1);
  }

  function analyzeBinary(d, known) {
    const B = createBinaryReader(d);
    const top = B.children(0);
    const diag = { kind: "binary", bytes: d.length, walkEnd: top.end, sections: top.list.length, found: {} };
    if (top.end < d.length - 2) diag.warning = "walk";
    // Abgeschnittene Datei (z. B. Autosave wird gerade noch geschrieben): lieber ablehnen als Teildaten liefern
    if (B.truncated) return { ok: false, error: "truncated", diag };

    // Datenbanken finden: Bloecke, deren Kinder ueberwiegend "<Zahl>={...}" sind (direkt oder eine Ebene tiefer).
    const dbs = [];
    function consider(path, v) {
      const kids = B.inner(v);
      const sample = kids.slice(0, 80);
      const keyed = sample.filter(c => c.k !== null && B.isNum(c.k)).length;
      if (sample.length < 1 || keyed / sample.length < 0.8) return false;
      dbs.push({ path, entries: kids.filter(c => c.k !== null && B.isNum(c.k) && B.isOpen(c.v)).map(c => ({ id: B.num(c.k), v: c.v })) });
      return true;
    }
    for (const sec of top.list) {
      if (sec.k === null || !B.isOpen(sec.v)) continue;
      const name = B.key(sec.k);
      if (consider(name, sec.v)) continue;
      for (const c of B.inner(sec.v)) {
        if (c.k !== null && !B.isNum(c.k) && B.isOpen(c.v)) consider(name + "/" + B.key(c.k), c.v);
      }
    }
    diag.databases = dbs.length;

    const fieldsOf = v => B.inner(v).filter(c => c.k !== null && !B.isNum(c.k));
    const sampleOf = (db, n = 300) => db.entries.length <= n ? db.entries
      : Array.from({ length: n }, (_, i) => db.entries[Math.floor(i * db.entries.length / n)]);

    // 1) Gebaeude: Feld mit bekanntem Gebaeudenamen, Liste mit Verfahrensnamen.
    let bdb = null, bScore = 0;
    for (const db of dbs) {
      const sample = sampleOf(db);
      const hits = sample.filter(e => fieldsOf(e.v).some(f => B.isStr(f.v) && known.buildings(B.str(f.v)))).length;
      const score = hits / Math.max(1, sample.length);
      if (score > bScore && hits >= 3) { bScore = score; bdb = db; }
    }
    if (!bdb) return { ok: false, error: "noBuildings", diag };
    const tally = () => new Map();
    const bump = (m, k, n = 1) => m.set(k, (m.get(k) || 0) + n);
    const tType = tally(), tPms = tally(), numStats = new Map();
    for (const e of sampleOf(bdb, 2000)) {
      for (const f of fieldsOf(e.v)) {
        const k = B.U(f.k);
        if (B.isStr(f.v) && known.buildings(B.str(f.v))) bump(tType, k);
        else if (B.isOpen(f.v)) {
          const list = B.strList(f.v);
          if (list && list.filter(known.methods).length >= list.length / 2) bump(tPms, k);
        } else if (B.isNum(f.v)) {
          const s = numStats.get(k) || { n: 0, values: [] };
          s.n++; s.values.push(B.num(f.v)); numStats.set(k, s);
        }
      }
    }
    const best = m => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const K_TYPE = best(tType), K_PMS = best(tPms);

    // 1b) Warenfluesse je Gebaeude: { … <Waren>={ <Warennummer>={ <Menge>=Festkomma … } } } – Eingang und Ausgang.
    //     Welcher Block der Ausgang ist, zeigt der Abgleich mit den Erzeugnissen der Produktionsverfahren.
    function flowOf(v) {
      if (!B.isOpen(v)) return null;
      for (const c of B.inner(v)) {
        if (c.k === null || B.isNum(c.k) || !B.isOpen(c.v)) continue;
        const items = B.inner(c.v);
        if (!items.length || !items.every(i => i.k !== null && B.isNum(i.k) && B.isOpen(i.v))) continue;
        const map = {};
        for (const i of items) {
          const a = B.inner(i.v).find(x => x.k !== null && B.U(x.v) === BT.FIX);
          if (a) map[B.num(i.k)] = B.fix(a.v);
        }
        return map;
      }
      return null;
    }
    let K_IN = null, K_OUT = null;
    if (known.goodsOrder && known.outputsOf) {
      const outScore = tally(), seen = tally();
      for (const e of sampleOf(bdb, 1500)) {
        const fields = fieldsOf(e.v);
        const pmField = fields.find(f => B.U(f.k) === K_PMS);
        const outs = known.outputsOf(pmField ? B.strList(pmField.v) || [] : []);
        for (const f of fields) {
          if (B.U(f.k) === K_PMS || !B.isOpen(f.v)) continue;
          const map = flowOf(f.v);
          if (!map || !Object.keys(map).length) continue;
          const goods = Object.keys(map).map(i => known.goodsOrder[i]);
          bump(seen, B.U(f.k));
          if (outs.size) bump(outScore, B.U(f.k), goods.filter(g => outs.has(g)).length / goods.length);
        }
      }
      const flowToks = [...seen.entries()].filter(([, n]) => n >= 3).map(([k]) => k);
      if (flowToks.length >= 2) {
        flowToks.sort((a, b) => (outScore.get(b) || 0) / seen.get(b) - (outScore.get(a) || 0) / seen.get(a));
        K_OUT = flowToks[0];
        K_IN = flowToks.slice(1).sort((a, b) => seen.get(b) - seen.get(a))[0];
      }
    }

    // 2) Laender: Feld mit dreistelligem Kuerzel.
    let cdb = null, cScore = 0, K_DEF = null;
    for (const db of dbs) {
      if (db === bdb) continue;
      const sample = sampleOf(db, 120);
      const t = tally();
      let hits = 0;
      for (const e of sample) {
        const f = fieldsOf(e.v).find(x => B.isStr(x.v) && TAG.test(B.str(x.v)));
        if (f) { hits++; bump(t, B.U(f.k)); }
      }
      const score = hits / Math.max(1, sample.length);
      if (score > cScore && hits >= 2) { cScore = score; cdb = db; K_DEF = best(t); }
    }
    if (!cdb) return { ok: false, error: "noCountries", diag };
    const countries = {};
    for (const e of cdb.entries) {
      const f = fieldsOf(e.v).find(x => B.U(x.k) === K_DEF && B.isStr(x.v));
      if (f) countries[e.id] = B.str(f.v);
    }
    const isCountry = id => Object.prototype.hasOwnProperty.call(countries, id);

    // 2b) Staatsfinanzen. Im Laendereintrag steckt ein Block mit
    //     - zwei Festkommafeldern, von denen je Land hoechstens eines > 0 ist: Goldreserven ODER Schulden,
    //     - einem Verlaufsblock, dessen Festkommafeld das Vermoegen (Reserven - Schulden) der naechsten Woche haelt
    //       (= Vermoegen + Wochensaldo; vom Spieler bestaetigt: Laender mit diesem Wert im Minus haben Schulden),
    //     - zwei Listen gleicher Laenge je Land: Einnahmen- (16) und Ausgabenposten (22) pro Woche.
    //     Gegenprobe: Einnahmen - Ausgaben = naechste Woche - jetzt. Welche Liste die Ausgaben sind, belegt zusaetzlich
    //     der Zinsposten: Er ist genau bei Laendern mit Schulden belegt (echte Saves: 50 von 50, bei 0 von 290 ohne Schulden).
    //     Das BIP kommt aus dem Wochenverlauf im Laendereintrag (2c); das groesste Festkommafeld des Blocks ist nur der Ersatz.
    const finance = {};
    const marketPrices = {}; // Land (Marktfuehrer) -> {Ware: Preis}
    let FIN = null;
    {
      const ents = cdb.entries;
      const blockTok = tally();
      for (const e of sampleOf(cdb, 400)) for (const f of fieldsOf(e.v)) {
        if (B.isOpen(f.v) && B.inner(f.v).filter(x => x.k !== null && B.U(x.v) === BT.FIX).length >= 3) bump(blockTok, B.U(f.k));
      }
      const readBlock = v => {
        const sc = new Map(), lists = new Map(), series = new Map();
        for (const x of B.inner(v)) {
          if (x.k === null) continue;
          const k = B.U(x.k);
          if (B.U(x.v) === BT.FIX) sc.set(k, B.fix(x.v));
          else if (B.isOpen(x.v)) {
            const it = B.inner(x.v);
            if (it.length && it.every(i => i.k === null && B.U(i.v) === BT.FIX)) lists.set(k, it.map(i => B.fix(i.v)));
            else { const fx = it.filter(i => i.k !== null && B.U(i.v) === BT.FIX); if (fx.length === 1) series.set(k, B.fix(fx[0].v)); }
          }
        }
        return { sc, lists, series };
      };
      // "ungefaehr gleich": kleine Laender haben kleine Betraege, daher relative Toleranz plus fester Sockel
      const near = (a, b) => Math.abs(a - b) <= 0.25 * Math.max(Math.abs(a), Math.abs(b)) + 1000;
      for (const [kb] of [...blockTok.entries()].sort((a, b) => b[1] - a[1]).filter(([, n]) => n >= 3)) {
        const rows = [];
        for (const e of sampleOf(cdb, 600)) {
          const bf = fieldsOf(e.v).find(f => B.U(f.k) === kb && B.isOpen(f.v));
          if (bf) rows.push(readBlock(bf.v));
        }
        if (rows.length < 3) continue;
        const keys = [...new Set(rows.flatMap(r => [...r.sc.keys()]))];
        const seriesKeys = [...new Set(rows.flatMap(r => [...r.series.keys()]))];
        let found = null;
        for (const a of keys) for (const b of keys) {
          if (found || a === b) continue;
          let both = 0, onlyA = 0, onlyB = 0;
          for (const r of rows) {
            const x = r.sc.get(a) || 0, y = r.sc.get(b) || 0;
            if (x > 0 && y > 0) both++; else if (x > 0) onlyA++; else if (y > 0) onlyB++;
          }
          if (both || !onlyA || !onlyB || onlyA + onlyB < rows.length * 0.9) continue;
          // Verlauf ~ Vermoegen (b - a) = Reserven - Schulden (plus ein Wochensaldo)  ->  b = Reserven, a = Schulden
          for (const ks of seriesKeys) {
            const hits = rows.filter(r => r.series.has(ks) && near(r.series.get(ks), (r.sc.get(b) || 0) - (r.sc.get(a) || 0))).length;
            if (hits >= rows.length * 0.7) { found = { reserves: b, debt: a, hist: ks }; break; }
          }
        }
        if (!found) continue;
        // Einnahmen/Ausgaben: zwei Listen; Gegenprobe gegen den Wochensaldo (Verlauf = Vermoegen der naechsten Woche)
        const lenOf = tally();
        for (const r of rows) for (const [k, l] of r.lists) bump(lenOf, k + ":" + l.length);
        const listKeys = [...new Set([...lenOf.keys()].filter(x => lenOf.get(x) >= rows.length * 0.9).map(x => Number(x.split(":")[0])))];
        let inc = null, exp = null;
        if (listKeys.length >= 2) {
          let bestScore = 0;
          const sum = l => (l || []).reduce((s, v) => s + v, 0);
          for (const i of listKeys) for (const j of listKeys) {
            if (i === j) continue;
            const ok = rows.filter(r => {
              const worth = (r.sc.get(found.reserves) || 0) - (r.sc.get(found.debt) || 0);
              const balance = r.series.get(found.hist) - worth; // Ueberschuss erhoeht das Vermoegen der naechsten Woche
              return near(sum(r.lists.get(i)) - sum(r.lists.get(j)), balance);
            }).length / rows.length;
            if (ok > bestScore) { bestScore = ok; inc = i; exp = j; }
          }
          if (bestScore < 0.6) inc = exp = null;
          found.listCheck = Math.round(bestScore * 1000) / 1000;
          // Zweite, vom Vorzeichen des Verlaufs unabhaengige Probe: Die Ausgabenliste hat einen Zinsposten,
          // der genau dann > 0 ist, wenn das Land Schulden hat. Steht er in der anderen Liste, sind die beiden vertauscht.
          const interestSlot = key => {
            const withDebt = rows.filter(r => (r.sc.get(found.debt) || 0) > 0).length;
            if (!withDebt || withDebt === rows.length) return null;
            const len = Math.max(0, ...rows.map(r => (r.lists.get(key) || []).length));
            for (let s = 0; s < len; s++) {
              const agree = rows.filter(r => (((r.lists.get(key) || [])[s] || 0) > 0) === ((r.sc.get(found.debt) || 0) > 0)).length;
              if (agree >= rows.length * 0.97) return s;
            }
            return null;
          };
          if (inc !== null) {
            const si = interestSlot(inc), se = interestSlot(exp);
            if (si !== null && se === null) { [inc, exp] = [exp, inc]; found.swappedByInterest = true; }
            found.interestSlot = si !== null && se === null ? si : se;
          }
        }
        // Kreditlimit: Festkommafeld mit dem hoechsten Median, das bei allen Laendern steht und nie unter 100 000 liegt
        // (Spiel: Ruecklagen aller Gebaeude + 100 000 + 0,5 x BIP; am Klartext-Save als "credit" bestaetigt). Es ist NICHT das BIP.
        let credit = null, cMed = -Infinity;
        for (const k of keys) {
          if (k === found.reserves || k === found.debt) continue;
          const vals = rows.map(r => r.sc.get(k)).filter(v => v !== undefined);
          if (vals.length < rows.length * 0.9 || vals.some(v => v < 99999)) continue;
          const med = vals.slice().sort((x, y) => x - y)[vals.length >> 1];
          if (med > cMed) { cMed = med; credit = k; }
        }
        FIN = { block: kb, ...found, income: inc, expenses: exp, credit };
        break;
      }
      // Marktpreise: Warenkarte im selben Block, deren Werte fast alle im Preisrahmen des Spiels liegen
      // (Grundpreis -75 % ... +75 %); die Karte, die bei den meisten Laendern steht (Marktfuehrer), gewinnt.
      if (FIN && known.goodsCost && known.goodsOrder) {
        const cand = tally();
        for (const e of sampleOf(cdb, 600)) {
          const bf = fieldsOf(e.v).find(f => B.U(f.k) === FIN.block && B.isOpen(f.v));
          if (!bf) continue;
          for (const x of B.inner(bf.v)) {
            if (x.k === null || !B.isOpen(x.v)) continue;
            const m = flowOf(x.v);
            if (!m) continue;
            const vals = Object.entries(m).map(([i, p]) => [known.goodsCost[known.goodsOrder[i]] || 0, p]).filter(([base]) => base > 0);
            if (vals.length >= 20 && vals.filter(([base, p]) => p >= base * 0.24 && p <= base * 1.76).length >= vals.length * 0.9) bump(cand, B.U(x.k));
          }
        }
        FIN.prices = best(cand) ?? null;
      }
      if (FIN) {
        const sum = l => (l || []).reduce((s, v) => s + v, 0);
        for (const e of ents) {
          const bf = fieldsOf(e.v).find(f => B.U(f.k) === FIN.block && B.isOpen(f.v));
          if (!bf || !isCountry(e.id)) continue;
          const r = readBlock(bf.v);
          const income = FIN.income !== null ? sum(r.lists.get(FIN.income)) : null;
          const expenses = FIN.expenses !== null ? sum(r.lists.get(FIN.expenses)) : null;
          finance[e.id] = { reserves: r.sc.get(FIN.reserves) || 0, debt: r.sc.get(FIN.debt) || 0, gdp: null,
            credit: FIN.credit !== null ? r.sc.get(FIN.credit) ?? null : null,
            gdpChange: null, income, expenses, balance: income !== null && expenses !== null ? income - expenses : null,
            incomeItems: FIN.income !== null ? r.lists.get(FIN.income) || null : null, expenseItems: FIN.expenses !== null ? r.lists.get(FIN.expenses) || null : null };
          if (FIN.prices !== null && FIN.prices !== undefined) {
            const pm = B.inner(bf.v).find(x => x.k !== null && B.U(x.k) === FIN.prices);
            const m = pm ? flowOf(pm.v) : null;
            if (m) marketPrices[e.id] = Object.fromEntries(Object.entries(m).map(([i, p]) => [known.goodsOrder[i] || "good_" + i, Math.round(p * 100) / 100]));
          }
        }
      }
    }

    // 2c) BIP wie im Spiel: Jedes Land fuehrt einen Wochenverlauf {Datum, Anzahl, Werte} (die Kurve im BIP-Fenster).
    //     Der letzte Wert ist das BIP der letzten Woche (im Spiel tagesaktuell, daher bis ~1 % Abweichung), der Wert
    //     52 Wochen davor ergibt die Veraenderung im Jahr. Das Feld im Finanzblock liegt beim Spieler 12 % zu hoch
    //     (76,1 statt 68,0 Mio) und ist bei anderen Laendern um bis zu Faktor 5 daneben -> nur Ersatz ohne Verlauf.
    let GDPK = null, gdpStep = null;
    if (FIN) {
      const seriesOf = v => {
        if (!B.isOpen(v)) return null;
        for (const a of B.inner(v)) {
          if (a.k === null || !B.isOpen(a.v)) continue;
          for (const b of B.inner(a.v)) {
            if (b.k === null || !B.isNum(b.k) || !B.isOpen(b.v)) continue;
            const f = B.inner(b.v);
            const list = f.find(x => x.k !== null && B.isOpen(x.v) && B.inner(x.v).length >= 2 && B.inner(x.v).every(i => i.k === null && B.U(i.v) === BT.FIX));
            const ints = f.filter(x => x.k !== null && B.isNum(x.v)).map(x => B.num(x.v));
            const date = ints.find(n => n >= HOURS_1836 && n <= HOURS_1836 + HOURS_YEAR * 200);
            const count = ints.find(n => n !== date && n >= 0 && n < 100000);
            if (!list || count === undefined) continue;
            const vals = B.inner(list.v).map(i => B.fix(i.v)), n = vals.length;
            const ordered = count < n ? vals.slice(0, count) : vals.slice(count % n).concat(vals.slice(0, count % n));
            return { ordered, date, count };
          }
        }
        return null;
      };
      // Kandidaten: Verlaeufe direkt im Laendereintrag, die bei den meisten Laendern stehen; der mit den groessten Werten ist das BIP
      const lastOf = tally(), sums = new Map(), sample = sampleOf(cdb, 400);
      for (const e of sample) for (const f of fieldsOf(e.v)) {
        const s = seriesOf(f.v);
        if (!s || !s.ordered.length) continue;
        const k = B.U(f.k), last = s.ordered[s.ordered.length - 1];
        bump(lastOf, k);
        if (!sums.has(k)) sums.set(k, []);
        sums.get(k).push(last);
      }
      let bestMed = 0;
      for (const [k, n] of lastOf) {
        if (n < sample.length * 0.5) continue;
        const v = sums.get(k).slice().sort((a, b) => a - b), med = v[v.length >> 1];
        if (med > bestMed) { bestMed = med; GDPK = k; }
      }
      if (GDPK !== null) {
        for (const e of cdb.entries) {
          if (!finance[e.id]) continue;
          const f = fieldsOf(e.v).find(x => B.U(x.k) === GDPK);
          const s = f ? seriesOf(f.v) : null;
          if (!s || !s.ordered.length) { finance[e.id].gdp = null; continue; }
          if (gdpStep === null && s.date !== undefined && s.count > 0) {
            const st = Math.round((s.date - HOURS_1836) / 24 / s.count);
            gdpStep = st >= 1 && st <= 31 ? st : 7;
          }
          const o = s.ordered, back = Math.round(364 / (gdpStep || 7));
          finance[e.id].gdp = o[o.length - 1];
          finance[e.id].gdpChange = o.length > back ? o[o.length - 1] - o[o.length - 1 - back] : null;
        }
      }
    }

    // 3) Forschung: Liste mit Technologienamen + Zahlenfeld, das auf ein Land zeigt (= Token "country").
    let tdb = null, tScore = 0;
    for (const db of dbs) {
      if (db === bdb || db === cdb) continue;
      const sample = sampleOf(db, 120);
      const hits = sample.filter(e => fieldsOf(e.v).some(f => { const l = B.strList(f.v); return l && l.filter(known.techs).length >= l.length / 2; })).length;
      const score = hits / Math.max(1, sample.length);
      if (score > tScore && hits >= 1) { tScore = score; tdb = db; }
    }
    let K_COUNTRY = null, K_ACQ = null;
    const techs = {};
    if (tdb) {
      const listLen = tally(), owner = tally();
      for (const e of sampleOf(tdb, 400)) {
        for (const f of fieldsOf(e.v)) {
          const l = B.strList(f.v);
          if (l && l.filter(known.techs).length >= l.length / 2) bump(listLen, B.U(f.k), l.length);
          else if (B.isNum(f.v) && isCountry(B.num(f.v))) bump(owner, B.U(f.k));
        }
      }
      K_ACQ = best(listLen); // laengste Liste = erforschte Technologien
      K_COUNTRY = best(owner);
      for (const e of tdb.entries) {
        let c = null, list = null;
        for (const f of fieldsOf(e.v)) {
          const k = B.U(f.k);
          if (k === K_COUNTRY && B.isNum(f.v)) c = B.num(f.v);
          else if (k === K_ACQ) list = B.strList(f.v);
        }
        if (c !== null && list) techs[c] = list.filter(known.techs);
      }
    }

    // 4) Staaten: Datenbank, deren Eintraege ein Land-Feld haben und deren IDs die Staatsfelder der Gebaeude abdecken.
    const stateCandidates = [];
    for (const [k, s] of numStats) if (s.n >= 3) stateCandidates.push(k);
    const NO_ID = 0xFFFFFFFF;
    let sdb = null, K_STATE = null, sCover = 0, sScore = 0, K_OWNER = K_COUNTRY;
    for (const db of dbs) {
      if (db === bdb || db === cdb || db === tdb) continue;
      const sample = sampleOf(db, 120);
      const own = tally();
      for (const e of sample) for (const f of fieldsOf(e.v)) if (B.isNum(f.v) && isCountry(B.num(f.v))) bump(own, B.U(f.k));
      const ownerTok = K_COUNTRY !== null && own.has(K_COUNTRY) ? K_COUNTRY : best(own);
      if (ownerTok === undefined || (own.get(ownerTok) || 0) < sample.length * 0.6) continue;
      const ids = new Set(db.entries.map(e => e.id));
      for (const k of stateCandidates) {
        // 0xFFFFFFFF = "kein Staat": verwaiste Gebaeudeeintraege (in echten Saves 0-60 je Partie) zaehlen nicht mit.
        const vals = numStats.get(k).values.filter(v => v !== NO_ID);
        if (!vals.length) continue;
        const cover = vals.filter(v => ids.has(v)).length / vals.length;
        // Jedes Gebaeude liegt in einem Staat: Abdeckung ~100 %. Dazu viele verschiedene Staaten (distinct) und
        // ein hoher Anteil genutzter Eintraege (usage) – Charaktere/Pops (riesig) und Kleinst-Datenbanken fallen so heraus.
        const distinct = new Set(vals.filter(v => ids.has(v))).size;
        const usage = distinct / Math.max(1, ids.size);
        const score = (cover >= 0.99 ? 1 : cover >= 0.9 ? 0.01 : 0) * distinct * usage;
        if (score > sScore) { sScore = score; sCover = cover; sdb = db; K_STATE = k; K_OWNER = ownerTok; }
      }
    }
    if (!sdb || sCover < 0.9) return { ok: false, error: "noStates", diag: { ...diag, stateCoverage: sCover } };
    const states = {}, stateNames = {};
    for (const e of sdb.entries) {
      const fields = fieldsOf(e.v);
      const f = fields.find(x => B.U(x.k) === K_OWNER && B.isNum(x.v));
      if (f) states[e.id] = B.num(f.v);
      const nm = fields.find(x => B.isStr(x.v) && /^STATE_/.test(B.str(x.v)));
      if (nm) stateNames[e.id] = B.str(nm.v);
    }

    // 5) Stufen: Ganzzahlfeld (ausser Staat), das in (fast) allen Gebaeuden steht und plausible Werte hat.
    //    Gibt es mehrere (z. B. Stufen und aktive Stufen), zaehlt das mit der groesseren Summe: Stufen >= aktive Stufen.
    let K_LEVELS = null;
    let levelCands = [...numStats].filter(([k, s]) => k !== K_STATE
      && s.values.filter(v => v >= 0 && v <= 5000).length / s.values.length >= 0.95
      && s.values.some(v => v > 0));
    // Gegenprobe: Stufen haengen mit dem Ausstoss zusammen (Ausstoss / Grundausstoss je Stufe). Felder ohne diesen
    // Zusammenhang (z. B. Laendernummern) fallen weg; besteht keins die Probe, bleibt die Auswahl wie zuvor.
    if (known.baseOutput && K_OUT !== null && levelCands.length > 1) {
      const sample = sampleOf(bdb, 600).map(e => fieldsOf(e.v));
      const corr = (xs, ys) => {
        const n = xs.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
        let sxy = 0, sxx = 0, syy = 0;
        for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
        return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
      };
      const passing = levelCands.filter(([k]) => {
        const xs = [], ys = [];
        for (const fields of sample) {
          const lf = fields.find(f => B.U(f.k) === k && B.isNum(f.v));
          const pf = fields.find(f => B.U(f.k) === K_PMS), of = fields.find(f => B.U(f.k) === K_OUT);
          if (!lf || !pf || !of) continue;
          const out = flowOf(of.v) || {}, base = known.baseOutput(B.strList(pf.v) || []);
          const g = Object.keys(base).find(x => base[x] > 0 && out[x] > 0);
          if (!g) continue;
          xs.push(B.num(lf.v)); ys.push(out[g] / base[g]);
        }
        return xs.length < 10 || corr(xs, ys) >= 0.5;
      });
      diag.found.levelCandidates = levelCands.length + "→" + passing.length;
      if (passing.length) levelCands = passing;
    }
    const maxN = Math.max(0, ...levelCands.map(([, s]) => s.n));
    let lBest = -1;
    for (const [k, s] of levelCands) {
      if (s.n < maxN * 0.95) continue;
      const sum = s.values.reduce((a, b) => a + b, 0);
      if (sum > lBest) { lBest = sum; K_LEVELS = k; }
    }
    if (K_LEVELS === null) return { ok: false, error: "noLevels", diag };

    // 5b) Besetzte Stufen und Durchsatz-Faktor: per Gegenprobe Ausstoss = Grundwert x besetzte Stufen x Durchsatz.
    let K_STAFFED = null, K_THRU = null, staffMatch = 0;
    if (known.baseOutput && K_OUT !== null) {
      const sample = [];
      for (const e of sampleOf(bdb, 600)) {
        const fixes = {}; let pms = [], out = null;
        for (const f of fieldsOf(e.v)) {
          const k = B.U(f.k);
          if (B.U(f.v) === BT.FIX) fixes[k] = B.fix(f.v);
          else if (k === K_PMS) pms = B.strList(f.v) || [];
          else if (k === K_OUT) out = flowOf(f.v);
        }
        const base = known.baseOutput(pms);
        const main = Object.keys(base).sort((a, b) => base[b] - base[a])[0];
        const idx = main ? known.goodsOrder.indexOf(main) : -1;
        if (out && idx >= 0 && out[idx] > 0) sample.push({ ratio: out[idx] / base[main], fixes });
      }
      const tokens = [...new Set(sample.flatMap(r => Object.keys(r.fixes).map(Number)))];
      const close = (a, b) => Math.abs(a - b) <= 0.015 * Math.max(1, Math.abs(b));
      for (const a of tokens) for (const t of [null, ...tokens]) {
        if (t === a) continue;
        const hits = sample.filter(r => r.fixes[a] !== undefined && close(r.ratio, r.fixes[a] * (t === null ? 1 : r.fixes[t] ?? 1))).length;
        const rate = hits / Math.max(1, sample.length);
        if (rate > staffMatch) { staffMatch = rate; K_STAFFED = a; K_THRU = t; }
      }
      if (staffMatch < 0.8) { K_STAFFED = null; K_THRU = null; }
    }

    // 5c') Umsatz je Gebaeude: Festkommafeld, das geteilt durch die Ausstossmenge (Gebaeude mit einer Ware) je Land
    //      einen einheitlichen Preis ergibt, der grob im Preisrahmen liegt (Median 20 % ... 180 % des Grundpreises; das Spiel erlaubt
    //      -75 % ... +75 %, lokale Preise und Rundung brauchen etwas Spielraum).
    //      Die Warenkosten ergeben je Menge aehnlich einheitliche Werte; sie fehlen aber bei Gebaeuden ohne Eingaenge (Hoefe,
    //      Holzfaeller), der Umsatz steht bei (fast) jedem Gebaeude mit Ausstoss: Abdeckung >= 80 % (in Saves von 1.13 und 1.15
    //      sonst teils verwechselt). Im Spaetspiel haben fast alle Gebaeude Eingaenge; dann entscheidet die Groesse: Der Umsatz
    //      liegt bei den meisten Gebaeuden ueber den Warenkosten.
    let K_REV = null, revScore = Infinity;
    if (known.goodsCost && K_OUT !== null) {
      const groups = new Map(); // token -> Map(country|good -> [preise])
      const cover = tally(); let considered = 0; // token -> Gebaeude mit Wert > 0; betrachtete Gebaeude
      const perBuilding = []; // je betrachtetem Gebaeude: token -> Wert (fuer den Groessenvergleich)
      for (const e of sampleOf(bdb, 3000)) {
        const fields = fieldsOf(e.v);
        const outF = fields.find(f => B.U(f.k) === K_OUT);
        const stF = fields.find(f => B.U(f.k) === K_STATE);
        const out = outF ? flowOf(outF.v) : null;
        if (!out || !stF) continue;
        const goods = Object.entries(out).filter(([, v]) => v > 1);
        if (goods.length !== 1) continue;
        const [gi, amount] = goods[0];
        const good = known.goodsOrder[gi];
        const owner = states[B.num(stF.v)];
        if (!known.goodsCost[good] || owner === undefined) continue;
        considered++;
        const vals = new Map();
        perBuilding.push(vals);
        for (const f of fields) {
          if (B.U(f.v) !== BT.FIX) continue;
          const val = B.fix(f.v);
          if (!(val > 0)) continue;
          bump(cover, B.U(f.k)); vals.set(B.U(f.k), val);
          const m = groups.get(B.U(f.k)) || new Map();
          const key = owner + "|" + good;
          (m.get(key) || m.set(key, []).get(key)).push(val / amount);
          groups.set(B.U(f.k), m);
        }
      }
      const passing = [];
      for (const [tok, m] of groups) {
        let n = 0, disp = 0, inRange = 0;
        for (const [key, prices] of m) {
          if (prices.length < 3) continue;
          const sorted = prices.slice().sort((a, b) => a - b), med = sorted[sorted.length >> 1];
          const base = known.goodsCost[key.split("|")[1]];
          n++; disp += (sorted[sorted.length - 1] - sorted[0]) / med;
          if (med >= base * 0.2 && med <= base * 1.8) inRange++;
        }
        if (n >= 3 && inRange / n >= 0.9 && (cover.get(tok) || 0) >= considered * 0.8) passing.push({ tok, disp: disp / n });
      }
      passing.sort((a, b) => a.disp - b.disp);
      if (passing.length) { K_REV = passing[0].tok; revScore = passing[0].disp; }
      // Groessenvergleich: liegt ein anderer Kandidat bei den meisten Gebaeuden darueber, ist er der Umsatz
      for (const c of passing.slice(1)) {
        let both = 0, above = 0;
        for (const vals of perBuilding) if (vals.has(c.tok) && vals.has(K_REV)) { both++; if (vals.get(c.tok) > vals.get(K_REV)) above++; }
        if (both >= 10 && above >= both * 0.7) { K_REV = c.tok; revScore = c.disp; }
      }
    }

    // 5c'') Gebaeudefinanzen und Mangelstrafe (am Klartext-Save 1.15.3 geprueft), je am Inhalt erkannt:
    //   - Warenkosten: Festkommafeld (fast) nur bei Gebaeuden mit Eingaengen, ~ Summe Eingang x Grundpreis (Preise schwanken)
    //   - Gewinn nach Ruecklagen: Festkommafeld in fast allen Gebaeuden, auch negativ (Regierungsgebaeude zahlt der Haushalt),
    //     hoechstens Erloes - Warenkosten; von den Kandidaten (nach Ruecklagen, nach Investitionen) der groessere
    //   - Kasse (Ruecklagen): Festkommafeld >= 0, viele Werte runde Tausender (volle Kasse = Obergrenze je Stufe)
    //   - Mangelstrafe: Festkommafeld 0 < x <= 0,75 bei wenigen Gebaeuden mit Eingaengen; ihr Ausstoss = Grundwert x besetzte
    //     Stufen x Durchsatz x (1 - x) (164 von 164 Gebaeuden)
    let K_COST = null, K_PROFIT = null, K_CASH = null, K_SHORT = null;
    {
      const sample = sampleOf(bdb, 4000).map(e => {
        const fx = new Map(); let inp = null, out = null, pms = [];
        for (const f of fieldsOf(e.v)) {
          const k = B.U(f.k);
          if (B.U(f.v) === BT.FIX) fx.set(k, B.fix(f.v));
          else if (k === K_IN) inp = flowOf(f.v);
          else if (k === K_OUT) out = flowOf(f.v);
          else if (k === K_PMS) pms = B.strList(f.v) || [];
        }
        return { fx, inp, out, pms };
      });
      const toks = new Set(sample.flatMap(r => [...r.fx.keys()]));
      [K_STAFFED, K_THRU, K_REV].forEach(k => toks.delete(k));
      const inValue = r => (r.inp ? Object.entries(r.inp).reduce((a, [gi, v]) => a + v * (known.goodsCost?.[known.goodsOrder?.[gi]] || 0), 0) : 0);
      if (known.goodsCost && known.goodsOrder && K_IN !== null) {
        let best = 0;
        for (const k of toks) {
          let withIn = 0, has = 0, noIn = 0, noInHas = 0;
          const ratios = [];
          for (const r of sample) {
            const iv = inValue(r), v = r.fx.get(k);
            if (iv > 0) { withIn++; if (v !== undefined) { has++; if (v > 0) ratios.push(v / iv); } }
            else { noIn++; if (v > 0) noInHas++; }
          }
          if (ratios.length < 10) continue;
          ratios.sort((a, b) => a - b);
          const med = ratios[ratios.length >> 1], fit = ratios.filter(x => x >= 0.2 && x <= 3).length / ratios.length;
          const score = (has / withIn) * fit * (1 - noInHas / Math.max(1, noIn));
          if (med >= 0.3 && med <= 2 && fit >= 0.8 && score > best) { best = score; K_COST = k; }
        }
        if (best < 0.6) K_COST = null;
      }
      let bestSum = -Infinity;
      for (const k of toks) {
        if (k === K_COST) continue;
        let has = 0, neg = 0, checked = 0, ok = 0, sum = 0;
        for (const r of sample) {
          const v = r.fx.get(k);
          if (v === undefined) continue;
          has++; sum += v; if (v < 0) neg++;
          const sales = K_REV !== null ? r.fx.get(K_REV) || 0 : 0;
          if (sales > 0) { checked++; if (v <= sales - (K_COST !== null ? r.fx.get(K_COST) || 0 : 0) + Math.max(1, sales * 0.01)) ok++; }
        }
        // (einige Gebaeude haben weitere Einnahmen, z. B. Handel oder Beteiligungen: 94-97 % in Saves von 1.13 und 1.15)
        if (has < sample.length * 0.85 || neg < has * 0.02 || checked < 10 || ok < checked * 0.9) continue;
        if (sum > bestSum) { bestSum = sum; K_PROFIT = k; }
      }
      let bestRound = 0;
      for (const k of toks) {
        if (k === K_COST || k === K_PROFIT) continue;
        let has = 0, neg = 0, round = 0;
        for (const r of sample) {
          const v = r.fx.get(k);
          if (v === undefined) continue;
          has++; if (v < 0) neg++; if (v >= 1000 && Math.abs(v / 1000 - Math.round(v / 1000)) < 1e-6) round++;
        }
        if (has < sample.length * 0.2 || neg) continue;
        if (round / has >= 0.25 && round / has > bestRound) { bestRound = round / has; K_CASH = k; }
      }
      if (known.baseOutput && K_OUT !== null && K_STAFFED !== null) {
        let bestRate = 0;
        for (const k of toks) {
          if (k === K_COST || k === K_PROFIT || k === K_CASH) continue;
          let has = 0, inRange = 0, checked = 0, match = 0;
          for (const r of sample) {
            const v = r.fx.get(k);
            if (v === undefined) continue;
            has++;
            if (v > 0 && v <= 0.76 && r.inp && Object.keys(r.inp).length) inRange++;
            const base = known.baseOutput(r.pms), main = Object.keys(base).sort((a, b) => base[b] - base[a])[0];
            const idx = main ? known.goodsOrder.indexOf(main) : -1, sf = r.fx.get(K_STAFFED), th = K_THRU !== null ? r.fx.get(K_THRU) ?? 1 : 1;
            if (idx >= 0 && r.out?.[idx] > 0 && sf > 0 && v < 1) { checked++; if (Math.abs(r.out[idx] / (base[main] * sf * th) / (1 - v) - 1) < 0.03) match++; }
          }
          if (!has || has > sample.length * 0.25 || inRange < has * 0.95 || checked < 3) continue;
          if (match / checked >= 0.8 && match / checked > bestRate) { bestRate = match / checked; K_SHORT = k; }
        }
      }
      const hx = k => (k === null ? null : "0x" + k.toString(16).padStart(4, "0"));
      diag.found.buildingFinance = { goodsCost: hx(K_COST), profit: hx(K_PROFIT), cash: hx(K_CASH), shortage: hx(K_SHORT) };
    }

    const buildings = [];
    for (const e of bdb.entries) {
      let type = null, state = null, levels = 0, pms = [], input = null, output = null, staffed = null, thru = null, revenue = null;
      let cost = null, profit = null, cash = null, shortage = null;
      for (const f of fieldsOf(e.v)) {
        const k = B.U(f.k);
        if (k === K_TYPE && B.isStr(f.v)) type = B.str(f.v);
        else if (k === K_STATE && B.isNum(f.v)) state = B.num(f.v) === NO_ID ? null : B.num(f.v);
        else if (k === K_LEVELS && B.isNum(f.v)) levels = B.num(f.v);
        else if (k === K_PMS) pms = B.strList(f.v) || [];
        else if (k === K_IN) input = flowOf(f.v);
        else if (k === K_OUT) output = flowOf(f.v);
        else if (k === K_STAFFED) staffed = B.fix(f.v);
        else if (k === K_THRU) thru = B.fix(f.v);
        else if (k === K_REV) revenue = B.fix(f.v);
        else if (k === K_COST) cost = B.fix(f.v);
        else if (k === K_PROFIT) profit = B.fix(f.v);
        else if (k === K_CASH) cash = B.fix(f.v);
        else if (k === K_SHORT) shortage = B.fix(f.v);
      }
      const named = map => (map ? Object.fromEntries(Object.entries(map).map(([i, v]) => [known.goodsOrder[i] || "good_" + i, v])) : {});
      if (type && state !== null && levels > 0) buildings.push({ type, state, levels, pms, input: named(input), output: named(output),
        staffed: K_STAFFED !== null ? (staffed ?? 0) : null, throughput: K_THRU !== null ? (thru ?? 1) : null, revenue,
        // Finanzen je Woche (null = nicht erkannt bzw. Feld fehlt; Kasse fehlt bei Regierungsgebaeuden) und Mangelstrafe
        cost: K_COST !== null ? cost ?? 0 : null, profit, cash, shortage: K_SHORT !== null ? shortage ?? 0 : null });
    }

    // 5d) Maerkte: Laender-Feld, das auf eine Markt-Datenbank zeigt, deren Eintraege ihrerseits auf ein Land
    //     ("Fuehrungsland") zeigen, das selbst in genau diesem Markt ist.
    const marketOf = {}, marketOwner = {};
    {
      const cFields = {};
      for (const e of cdb.entries) for (const f of fieldsOf(e.v)) if (B.isNum(f.v)) (cFields[B.U(f.k)] = cFields[B.U(f.k)] || {})[e.id] = B.num(f.v);
      let bestRate = 0, best = null, bestDb = null;
      for (const [tok, vals] of Object.entries(cFields)) {
        const valSet = new Set(Object.values(vals));
        if (Object.keys(vals).length < cdb.entries.length * 0.9) continue;
        for (const db of dbs) {
          if (db === cdb || db.entries.length < 2 || db.entries.length > cdb.entries.length) continue;
          const ids = new Set(db.entries.map(e => e.id));
          if (![...valSet].every(v => ids.has(v))) continue;
          let hits = 0;
          for (const e of db.entries) {
            const owner = fieldsOf(e.v).find(f => B.isNum(f.v) && isCountry(B.num(f.v)));
            if (owner && vals[B.num(owner.v)] === e.id) hits++;
          }
          const rate = hits / db.entries.length;
          if (rate > bestRate) { bestRate = rate; best = vals; bestDb = db; }
        }
      }
      if (best && bestRate >= 0.8) {
        Object.assign(marketOf, best);
        // Fuehrungsland je Markt (fuer die Beschriftung "Markt von ...")
        for (const e of bestDb.entries) {
          const owner = fieldsOf(e.v).find(f => B.isNum(f.v) && isCountry(B.num(f.v)));
          if (owner) marketOwner[e.id] = B.num(owner.v);
        }
      }
      diag.found.marketCheck = Math.round(bestRate * 1000) / 1000;
    }

    // 5e) Gesetze: Datenbank mit "law_…"-Namen und Land; aktive Gesetze tragen einen Wahrheitswert (= aktiv).
    const laws = {};
    for (const db of dbs) {
      const sample = sampleOf(db, 200);
      const lawTok = tally();
      for (const e of sample) for (const f of fieldsOf(e.v)) if (B.isStr(f.v) && /^law_/.test(B.str(f.v))) bump(lawTok, B.U(f.k));
      const K_LAW = best(lawTok);
      if (K_LAW === undefined || lawTok.get(K_LAW) < sample.length * 0.8) continue;
      const boolTok = tally();
      for (const e of sample) for (const f of fieldsOf(e.v)) if (B.U(f.v) === BT.BOOL && B.bool(f.v)) bump(boolTok, B.U(f.k));
      const K_ACTIVE = best(boolTok);
      for (const e of db.entries) {
        let law = null, c = null, active = false;
        for (const f of fieldsOf(e.v)) {
          const k = B.U(f.k);
          if (k === K_LAW && B.isStr(f.v)) law = B.str(f.v);
          else if (k === K_OWNER && B.isNum(f.v)) c = B.num(f.v);
          else if (k === K_ACTIVE && B.bool(f.v)) active = true;
        }
        if (law && c !== null && active) (laws[c] = laws[c] || []).push(law);
      }
      diag.found.laws = db.path;
      break;
    }

    // 5e) Handel der Handelszentren je Staat (seit 1.15; am Klartext-Save 1.15.3 geprueft): Block im Staatseintrag
    //     { goods={ <Ware>={ value=<Handelsvolumen> prestige_goods={0 0 0} } } }. Negativ = Einfuhr, positiv = Ausfuhr
    //     (Ware ohne eigene Herstellung -> immer negativ). Preisberichte haben dieselbe Form, aber nur positive Preise.
    //     Der Wert zaehlt in Einheiten der Handelskapazitaet: Menge pro Woche = Wert x gehandelte Menge der Ware
    //     (goods: traded_quantity) x (1 + state_trade_quantity_mult des Verfahrens im Handelszentrum des Staats).
    //     Probe USA 1869: Opium 157 x 5 x 1,5 = 1178, im Marktfenster 1,16 Tsd. Verkaufsauftraege bei Herstellung 0.
    const stateTrade = {};
    const stateTradeUsed = {}; // Staat -> genutzte Handelskapazitaet = Summe |Handelswert| (am Klartext-Save exakt trade_capacity_usage)
    let K_TRADE = null;
    if (known.goodsOrder) {
      const tradeOf = v => {
        if (!B.isOpen(v)) return null;
        const outer = B.inner(v);
        if (outer.length !== 1 || outer[0].k === null || !B.isOpen(outer[0].v)) return null;
        const items = B.inner(outer[0].v);
        if (!items.length) return null;
        const m = {};
        for (const it of items) {
          if (it.k === null || !B.isNum(it.k) || !B.isOpen(it.v) || B.num(it.k) >= known.goodsOrder.length) return null;
          const f = B.inner(it.v);
          const val = f.find(x => x.k !== null && B.U(x.v) === BT.FIX);
          const lst = f.find(x => x.k !== null && B.isOpen(x.v) && B.inner(x.v).length === 3 && B.inner(x.v).every(i => i.k === null));
          if (f.length !== 2 || !val || !lst) return null;
          m[known.goodsOrder[B.num(it.k)]] = B.fix(val.v);
        }
        return m;
      };
      const cand = tally(), neg = new Set();
      for (const e of sdb.entries) for (const f of fieldsOf(e.v)) {
        const m = tradeOf(f.v);
        if (!m) continue;
        bump(cand, B.U(f.k));
        if (Object.values(m).some(x => x < 0)) neg.add(B.U(f.k));
      }
      K_TRADE = [...cand].filter(([k]) => neg.has(k)).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
      // Verfahrens-Modifikator je Staat aus dem Handelszentrum dort (ein Handelszentrum je Staat)
      const qMult = {};
      for (const b of buildings) {
        const m = b.pms.reduce((a, pm) => a + (known.tradeQuantityMult?.[pm] || 0), 0);
        if (m) qMult[b.state] = m;
      }
      const tq = known.tradedQuantity;
      if (K_TRADE !== null) for (const e of sdb.entries) {
        const f = fieldsOf(e.v).find(x => B.U(x.k) === K_TRADE);
        const m = f ? tradeOf(f.v) : null;
        if (!m) continue;
        stateTradeUsed[e.id] = Math.round(Object.values(m).reduce((a, v) => a + Math.abs(v), 0) * 100) / 100;
        stateTrade[e.id] = tq ? Object.fromEntries(Object.entries(m).map(([g, v]) => [g, v * (tq[g] ?? 1) * (1 + (qMult[e.id] || 0))])) : m;
      }
      diag.found.trade = K_TRADE === null ? null : { token: "0x" + K_TRADE.toString(16).padStart(4, "0"), states: Object.keys(stateTrade).length,
        units: tq ? "quantity" : "capacity", statesWithMethodMult: Object.keys(qMult).length };
    }

    // 5e') Marktzugang je Staat = min(1, Infrastruktur / Infrastrukturbedarf). Kauf und Verkauf eines Staats zaehlen im Markt
    //      nur x seinem Marktzugang (Gebaeude, Pops, Handel). Am Klartext-Save 1.15.3 geprueft:
    //      - Bedarf: Festkommafeld = Summe Stufen x Bedarf je Stufe der Gebaeudegruppe (ohne Subsistenz), 713 von 794 Staaten
    //        exakt, 33 weitere auf 2 %; Modifikatoren (Ernte, Machtblock-Prinzipien) verschieben einzelne Staaten. Ohne Bedarf
    //        fehlt das Feld.
    //      - Infrastruktur: Festkommafeld in (fast) jedem Staat, immer > 0, deckt den Bedarf meist (die KI baut nach, sobald
    //        der Zugang unter 1,2 faellt; 92 % der Staaten) und steht direkt vor dem Bedarf. Die Buerokratiekosten (ebenfalls
    //        in jedem Staat, > 0) decken ihn nur in rund der Haelfte.
    let stateAccess = null; // Staat -> Marktzugang, nur Staaten unter 1 (null: Felder nicht erkannt)
    let stateInfra = null; // Staat -> [Infrastruktur, Bedarf] (fuer die Uebersicht Marktzugang)
    if (known.infraUsage) {
      const calc = {};
      for (const b of buildings) calc[b.state] = (calc[b.state] || 0) + b.levels * (known.infraUsage[b.type] || 0);
      const fixOf = new Map(), before = new Map(); // Token -> Staat -> Wert; Token -> vorangehendes Festkomma-Token -> Anzahl
      for (const e of sdb.entries) {
        const fields = fieldsOf(e.v);
        fields.forEach((f, i) => {
          if (B.U(f.v) !== BT.FIX) return;
          const k = B.U(f.k);
          (fixOf.get(k) || fixOf.set(k, new Map()).get(k)).set(e.id, B.fix(f.v));
          const p = fields[i - 1];
          if (p && B.U(p.v) === BT.FIX) bump(before.get(k) || before.set(k, tally()).get(k), B.U(p.k));
        });
      }
      const withCalc = sdb.entries.filter(e => calc[e.id] > 0);
      let K_IUSE = null, useRate = 0;
      for (const [k, m] of fixOf) {
        const hits = withCalc.filter(e => m.has(e.id) && Math.abs(m.get(e.id) - calc[e.id]) <= 0.01 + 0.03 * calc[e.id]).length;
        const rate = hits / Math.max(1, withCalc.length);
        if (rate > useRate) { useRate = rate; K_IUSE = k; }
      }
      if (useRate < 0.5) K_IUSE = null;
      let K_INFRA = null;
      const cands = [];
      if (K_IUSE !== null) {
        const use = fixOf.get(K_IUSE);
        for (const [k, m] of fixOf) {
          if (k === K_IUSE || m.size < sdb.entries.length * 0.95) continue;
          const vals = [...m.values()];
          if (vals.filter(v => v > 0).length < vals.length * 0.99) continue;
          let n = 0, covered = 0;
          for (const [id, u] of use) if (u > 0 && m.has(id)) { n++; if (m.get(id) >= u) covered++; }
          const adjacent = (before.get(K_IUSE)?.get(k) || 0) >= use.size * 0.9;
          cands.push({ k, rate: n ? covered / n : 0, adjacent });
        }
        cands.sort((a, b) => (b.adjacent - a.adjacent) || (b.rate - a.rate));
        const [c0, c1] = cands;
        // direkt davor und deckt den Bedarf meist; sonst nur bei deutlichem Abstand zum Naechstbesten
        if (c0 && ((c0.adjacent && c0.rate >= 0.5) || (c0.rate >= 0.8 && c0.rate - (c1?.rate || 0) >= 0.2))) K_INFRA = c0.k;
      }
      if (K_INFRA !== null) {
        stateAccess = {}; stateInfra = {};
        const inf = fixOf.get(K_INFRA), use = fixOf.get(K_IUSE);
        const r2 = x => Math.round(x * 100) / 100;
        for (const [id, v] of inf) stateInfra[id] = [r2(v), r2(use.get(id) || 0)];
        for (const [id, u] of use) {
          const v = inf.get(id);
          if (u > 0 && v !== undefined && v < u) stateAccess[id] = Math.max(0, v / u);
        }
      }
      const hx = k => (k === null ? null : "0x" + k.toString(16).padStart(4, "0"));
      const low = Object.values(stateAccess || {});
      diag.found.access = { usage: hx(K_IUSE), usageMatch: Math.round(useRate * 1000) / 1000, infrastructure: hx(K_INFRA),
        candidates: cands.map(c => ({ k: hx(c.k), rate: Math.round(c.rate * 100) / 100, adjacent: c.adjacent })),
        statesBelow: low.length, min: low.length ? Math.round(Math.min(...low) * 1000) / 1000 : null };
    }
    const accessOf = st => stateAccess?.[st] ?? 1;

    // 5e'') Handelskapazitaet je Staat (seit 1.15; am Klartext-Save 1.15.3 geprueft): Ganzzahlfeld nur in Staaten mit
    //       Handelszentrum (10 je besetzter Stufe, dazu Modifikatoren), meist >= genutzter Kapazitaet (= Summe |Handelswert|).
    //       Die genutzte Kapazitaet steht auch als eigenes Feld im Save; der Atlas rechnet sie aus den Handelswerten.
    let stateTradeCap = null; // Staat -> Handelskapazitaet (null: nicht erkannt)
    if (known.tradeCapacity && Object.keys(stateTradeUsed).length) {
      const tcStates = new Set(buildings.filter(b => b.pms.some(pm => known.tradeCapacity[pm]) && (b.staffed ?? b.levels) > 0).map(b => String(b.state)));
      const ints = new Map(); // Token -> Staat -> Wert
      for (const e of sdb.entries) for (const f of fieldsOf(e.v)) {
        if (!B.isNum(f.v) || B.U(f.k) === K_OWNER) continue;
        const k = B.U(f.k);
        (ints.get(k) || ints.set(k, new Map()).get(k)).set(String(e.id), B.num(f.v));
      }
      let best = null, bestScore = 0;
      for (const [k, m] of ints) {
        const inter = [...m.keys()].filter(id => tcStates.has(id)).length;
        const jacc = inter / Math.max(1, m.size + tcStates.size - inter);
        let n = 0, covered = 0;
        for (const [id, v] of m) if (stateTradeUsed[id] > 0) { n++; if (v >= stateTradeUsed[id] * 0.9 - 1) covered++; }
        const rate = n ? covered / n : 0;
        if (jacc >= 0.6 && rate >= 0.8 && jacc * rate > bestScore) { bestScore = jacc * rate; best = k; }
      }
      if (best !== null) stateTradeCap = Object.fromEntries(ints.get(best));
      diag.found.tradeCapacity = { token: best === null ? null : "0x" + best.toString(16).padStart(4, "0"), score: Math.round(bestScore * 1000) / 1000,
        statesWithTradeCenter: tcStates.size, states: stateTradeCap ? Object.keys(stateTradeCap).length : 0 };
    }

    // 5f) Bevoelkerung je Staat: Pops mit Beruf (Zeichenkette), Ort (Staat), Arbeitskraeften und Beschaeftigung je Gebaeude.
    //     Arbeitskraefte/Beschaeftigte stehen im Festkomma-Container UNskaliert (Wert x 100000 = Personen).
    // Berufe aus den Spieldaten (common/pop_types); ohne sie werden keine Pops gelesen
    const POP_TYPES = new Set(known.popTypes || []);
    const statePop = {};
    const popWealth = {}; // Land -> Wohlstandsstufe -> Verbraucher (Arbeitskraefte + 0,5 x Angehoerige)
    const popByType = {}; // Land -> Beruf -> { workforce, size, employed }
    const popGoods = {}; // Land -> Ware -> Konsum der Bevoelkerung pro Woche (aus den Kaufgewichten im Save)
    {
      let pdb = null, best0 = 0;
      for (const db of dbs) {
        if (db.entries.length < 100) continue;
        const sample = sampleOf(db, 150);
        const hits = sample.filter(e => fieldsOf(e.v).some(f => B.isStr(f.v) && POP_TYPES.has(B.str(f.v)))).length;
        if (hits / sample.length > best0 && hits / sample.length >= 0.8) { best0 = hits / sample.length; pdb = db; }
      }
      if (pdb) {
        const stateIds = new Set(Object.keys(states).map(Number));
        const typeTok = tally(), locTok = tally(), locStates = new Map();
        const samples = sampleOf(pdb, 1500).map(e => fieldsOf(e.v));
        for (const fields of samples) for (const f of fields) {
          if (B.isStr(f.v) && POP_TYPES.has(B.str(f.v))) bump(typeTok, B.U(f.k));
          else if (B.isNum(f.v) && stateIds.has(B.num(f.v))) {
            const k = B.U(f.k);
            bump(locTok, k);
            if (!locStates.has(k)) locStates.set(k, new Set());
            locStates.get(k).add(B.num(f.v));
          }
        }
        // Ort: das Feld, das die meisten verschiedenen Staaten abdeckt (nicht nur zufaellig gleiche Zahlen wie Kultur-IDs)
        const K_PT = best(typeTok);
        const K_LOC = [...locTok.keys()].sort((a, b) => (locStates.get(b).size - locStates.get(a).size) || (locTok.get(b) - locTok.get(a)))[0];
        // Felder eines Pops (am echten 1.15.3-Save mit Klartext-Gegenstueck geprueft):
        //   Arbeitskraefte und Angehoerige: Festkomma / 100 000; Arbeitsplatz: Gebaeude-ID (fehlt bei Arbeitslosen);
        //   Qualifizierte: { 15 <Berufs-Index>=<Personen> }, Index = Beruf in alphabetischer Reihenfolge der 15 Pop-Typen.
        //   Eine eigene "Beschaeftigung" gibt es nicht: Ein Pop mit Arbeitsplatz ist ganz beschaeftigt (sonst arbeitslos).
        //   (Ein Block mit Zahlen-Schluesseln und Festkomma-Werten ist die Unterstuetzung politischer Bewegungen.)
        const n = samples.length;
        const PT_ORDER = [...POP_TYPES].sort();
        const qualOf = v => {
          if (!B.isOpen(v)) return null;
          const it = B.inner(v);
          if (!it.length || it[0].k !== null || !B.isNum(it[0].v) || B.num(it[0].v) !== PT_ORDER.length) return null;
          const out = {};
          for (const i of it.slice(1)) {
            if (i.k === null || !B.isNum(i.k) || B.U(i.v) !== BT.FIX || B.num(i.k) >= PT_ORDER.length) return null;
            out[B.num(i.k)] = B.fix(i.v);
          }
          return out;
        };
        const qTok = tally();
        for (const fields of samples) for (const f of fields) if (qualOf(f.v)) bump(qTok, B.U(f.k));
        const K_QUAL = best(qTok);
        // Arbeitsplatz: Zahlenfeld, dessen Wert ein Gebaeude im SELBEN Staat ist (echt: 100 %, jedes andere Zahlenfeld ~0 %)
        const bStateById = new Map();
        for (const b of bdb.entries) { const f = fieldsOf(b.v).find(x => B.U(x.k) === K_STATE && B.isNum(x.v)); if (f) bStateById.set(b.id, B.num(f.v)); }
        const wpC = new Map();
        for (const fields of samples) {
          const locF = fields.find(f => B.U(f.k) === K_LOC && B.isNum(f.v));
          if (!locF) continue;
          for (const f of fields) if (B.isNum(f.v) && B.U(f.k) !== K_LOC) {
            const c = wpC.get(B.U(f.k)) || { n: 0, ok: 0 };
            c.n++; if (bStateById.get(B.num(f.v)) === B.num(locF.v)) c.ok++;
            wpC.set(B.U(f.k), c);
          }
        }
        const K_WP = [...wpC].filter(([, c]) => c.n >= n * 0.2 && c.ok >= c.n * 0.9).sort((a, b) => b[1].ok - a[1].ok)[0]?.[0];
        // Festkommafelder: Anwesenheit, Vorzeichen, Median, Schranke fuer die Qualifizierten (in Personen)
        const fx = new Map();
        let withWp = 0;
        for (const fields of samples) {
          const qf = K_QUAL !== undefined ? fields.find(f => B.U(f.k) === K_QUAL) : null;
          const q = qf ? qualOf(qf.v) : null;
          const qmax = q ? Math.max(0, ...Object.values(q)) : null;
          const hasWp = K_WP !== undefined && fields.some(f => B.U(f.k) === K_WP);
          if (hasWp) withWp++;
          for (const f of fields) if (B.U(f.v) === BT.FIX) {
            const k = B.U(f.k), v = B.fix(f.v);
            const c = fx.get(k) || { n: 0, neg: 0, vals: [], qn: 0, qok: 0, wp: 0 };
            c.n++; if (v < 0) c.neg++; c.vals.push(v); if (hasWp) c.wp++;
            if (qmax !== null) { c.qn++; if (qmax <= v * 100000 + 1) c.qok++; }
            fx.set(k, c);
          }
        }
        const med = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
        // Arbeitskraefte: nie negativ, bei jedem Pop mit Arbeitsplatz vorhanden, begrenzt jede Qualifiziertenzahl; davon das
        // kleinste Feld. (Anteil der Pops mit Feld: 1.15.3 91 %, 1.13.6 79 % – leere Pops haben keins.)
        // "Nie negativ" mit Spielraum fuer Rundungsreste einzelner Pops (1.13.6: 1 von 1212); echte Vorzeichenfelder 16-74 %
        const nonNeg = c => c.neg <= c.n * 0.002;
        const wfCands = [...fx].filter(([, c]) => c.n >= n * 0.5 && nonNeg(c) && (!c.qn || c.qok >= c.qn * 0.999)
          && (!withWp || c.wp >= withWp * 0.98));
        const K_WF = wfCands.sort((a, b) => med(a[1].vals) - med(b[1].vals))[0]?.[0];
        // Angehoerige: nie negativ, fast immer vorhanden, je Pop das 1,1- bis 8-Fache der Arbeitskraefte, wenig Streuung
        let K_DEP, K_WEALTH;
        if (K_WF !== undefined) {
          const ratios = new Map();
          for (const fields of samples) {
            const wfF = fields.find(f => B.U(f.k) === K_WF && B.U(f.v) === BT.FIX);
            const wf = wfF ? B.fix(wfF.v) : 0;
            if (wf <= 0) continue;
            for (const f of fields) if (B.U(f.v) === BT.FIX && B.U(f.k) !== K_WF) {
              const k = B.U(f.k); if (!ratios.has(k)) ratios.set(k, []); ratios.get(k).push(B.fix(f.v) / wf);
            }
          }
          K_DEP = [...ratios].filter(([k, r]) => {
            const c = fx.get(k); if (!c || c.n < n * 0.5 || !nonNeg(c)) return false;
            const s = r.slice().sort((x, y) => x - y), m = s[s.length >> 1], p95 = s[Math.floor(s.length * 0.95)];
            return m >= 1.1 && m <= 8 && p95 <= m * 4;
          }).sort((a, b) => fx.get(b[0]).n - fx.get(a[0]).n)[0]?.[0];
        }
        // Wohlstand: Ganzzahlfeld mit Werten 1..99 bei (fast) allen Pops und vielen verschiedenen Stufen (erstes solches Feld)
        {
          const wealthC = new Map(), order = [];
          for (const fields of samples) for (const f of fields) if (B.isNum(f.v) && B.U(f.k) !== K_WP && B.U(f.k) !== K_LOC) {
            const k = B.U(f.k), v = B.num(f.v);
            if (!wealthC.has(k)) { wealthC.set(k, { n: 0, ok: 0, vals: new Set() }); order.push(k); }
            const c = wealthC.get(k); c.n++; if (v >= 1 && v <= 99) { c.ok++; c.vals.add(v); }
          }
          K_WEALTH = order.find(k => { const c = wealthC.get(k); return c.n >= n * 0.9 && c.ok >= c.n * 0.95 && c.vals.size >= 5; });
        }
        // Kaufpakete je Staat und Kultur (am Klartext-Save 1.15.3 geprueft): Block im Staatseintrag
        //   { <Kultur-ID>={ pop_need_entry_data={ { weights={ <Ware>=<Gewicht> } } x Beduerfnisse } } }.
        //   Die Gewichte sind die tatsaechliche Aufteilung eines Beduerfnisses auf seine Waren (Spiel: Gewicht x Angebotsanteil,
        //   begrenzt). Welcher Eintrag welches Beduerfnis ist, zeigt seine Warenmenge. Kultur des Pops: das Zahlenfeld, dessen
        //   Wert bei (fast) allen Pops ein Schluessel dieses Blocks in ihrem Staat ist.
        let K_CULT, K_NEEDS = null, needIdx = null;
        const stateNeeds = {};
        if (known.popNeeds && known.buyPackages && known.goodsOrder && known.popSizePackage && known.dependentRatio !== null) {
          const needsOf = v => {
            if (!B.isOpen(v)) return null;
            const cults = B.inner(v);
            if (!cults.length) return null;
            const out = {};
            for (const c of cults) {
              if (c.k === null || !B.isNum(c.k) || !B.isOpen(c.v)) return null;
              const inner = B.inner(c.v);
              if (inner.length !== 1 || inner[0].k === null || !B.isOpen(inner[0].v)) return null;
              const entries = B.inner(inner[0].v);
              if (!entries.length || entries.some(x => x.k !== null || !B.isOpen(x.v))) return null;
              out[B.num(c.k)] = entries.map(x => {
                const w = B.inner(x.v), m = {};
                if (w.length === 1 && w[0].k !== null && B.isOpen(w[0].v)) {
                  for (const y of B.inner(w[0].v)) if (y.k !== null && B.isNum(y.k) && B.U(y.v) === BT.FIX) m[known.goodsOrder[B.num(y.k)] || "good_" + B.num(y.k)] = B.fix(y.v);
                }
                return m;
              });
            }
            return out;
          };
          const nNeeds = Object.keys(known.popNeeds).length;
          const cand = tally();
          for (const e of sampleOf(sdb, 300)) for (const f of fieldsOf(e.v)) {
            const m = needsOf(f.v);
            if (m && Object.values(m).every(l => l.length === nNeeds)) bump(cand, B.U(f.k));
          }
          K_NEEDS = best(cand) ?? null;
          if (K_NEEDS !== null) {
            for (const e of sdb.entries) {
              const f = fieldsOf(e.v).find(x => B.U(x.k) === K_NEEDS);
              const m = f ? needsOf(f.v) : null;
              if (m) stateNeeds[e.id] = m;
            }
            // Eintrag -> Beduerfnis ueber die Warenmenge (eindeutig je Beduerfnis)
            const setOf = list => list.slice().sort().join(",");
            const byGoods = {};
            for (const [need, goods] of Object.entries(known.popNeeds)) (byGoods[setOf(goods)] = byGoods[setOf(goods)] || []).push(need);
            needIdx = [];
            for (const m of Object.values(stateNeeds)) for (const l of Object.values(m)) l.forEach((w, i) => {
              if (needIdx[i]) return;
              const hit = byGoods[setOf(Object.keys(w))];
              if (hit && hit.length === 1) needIdx[i] = hit[0];
            });
            // Kultur: Zahlenfeld des Pops, dessen Wert ein Schluessel der Kaufpakete seines Staats ist
            const cc = new Map();
            for (const fields of samples) {
              const locF = fields.find(f => B.U(f.k) === K_LOC && B.isNum(f.v));
              const sn = locF ? stateNeeds[B.num(locF.v)] : null;
              if (!sn) continue;
              for (const f of fields) if (B.isNum(f.v) && B.U(f.k) !== K_LOC && B.U(f.k) !== K_WP) {
                const c = cc.get(B.U(f.k)) || { n: 0, ok: 0 }; c.n++; if (sn[B.num(f.v)]) c.ok++; cc.set(B.U(f.k), c);
              }
            }
            K_CULT = [...cc].filter(([, c]) => c.n >= n * 0.5 && c.ok >= c.n * 0.95).sort((a, b) => b[1].ok - a[1].ok)[0]?.[0];
          }
        }
        let needsHit = 0, needsMiss = 0;
        if (K_PT === undefined || K_LOC === undefined || K_WF === undefined) {
          // Diagnose: warum die Pops nicht gelesen werden (Kandidaten fuer Arbeitskraefte mit ihren Kennzahlen)
          const h = k => (k === undefined ? null : "0x" + k.toString(16).padStart(4, "0"));
          diag.found.popsFailed = { type: h(K_PT), location: h(K_LOC), workplace: h(K_WP), qualifications: h(K_QUAL), samples: n, withWorkplace: withWp,
            fixed: [...fx].sort((a, b) => b[1].n - a[1].n).slice(0, 8).map(([k, c]) => ({ k: h(k), n: c.n, neg: c.neg, qn: c.qn, qok: c.qok, wp: c.wp })) };
        }
        if (K_PT !== undefined && K_LOC !== undefined && K_WF !== undefined) {
          for (const e of pdb.entries) {
            let type = null, loc = null, wf = 0, dep = 0, wealth = 0, wp = null, qual = null, cult = null;
            for (const f of fieldsOf(e.v)) {
              const k = B.U(f.k);
              if (k === K_PT && B.isStr(f.v)) type = B.str(f.v);
              else if (k === K_LOC && B.isNum(f.v)) loc = B.num(f.v);
              else if (k === K_WF && B.U(f.v) === BT.FIX) wf = B.fix(f.v) * 100000;
              else if (k === K_DEP && B.U(f.v) === BT.FIX) dep = B.fix(f.v) * 100000;
              else if (k === K_WP && B.isNum(f.v)) wp = B.num(f.v);
              else if (k === K_QUAL) qual = qualOf(f.v);
              else if (k === K_WEALTH && B.isNum(f.v)) wealth = B.num(f.v);
              else if (k === K_CULT && B.isNum(f.v)) cult = B.num(f.v);
            }
            const size = wf + dep, employed = wp !== null ? wf : 0;
            // Konsum aus dem Save: Verbraucher x Kaufpaket(Wohlstand, Beduerfnis) x Anteil der Ware laut Kaufgewichten / Grundpreis
            if (needIdx && loc !== null && states[loc] !== undefined && wealth >= 1) {
              const list = stateNeeds[loc]?.[cult];
              const pk = known.buyPackages[wealth];
              if (list && pk) {
                needsHit++;
                // Kaufauftraege im Markt: x Marktzugang des Staats
                const consumers = (wf + known.dependentRatio * dep) * (known.consumptionMult?.[type] ?? 1) / known.popSizePackage * accessOf(loc);
                const into = (popGoods[states[loc]] = popGoods[states[loc]] || {});
                list.forEach((w, i) => {
                  const need = needIdx[i], val = need && pk[need];
                  if (!val) return;
                  const sum = Object.values(w).reduce((a, x) => a + Math.max(0, x), 0);
                  if (!(sum > 0)) return;
                  for (const [g, x] of Object.entries(w)) {
                    if (!(x > 0)) continue;
                    into[g] = (into[g] || 0) + consumers * val * (x / sum) / (known.goodsCost?.[g] || 1);
                  }
                });
              } else needsMiss++;
            }
            // Verbraucher je Land und Wohlstandsstufe: Arbeitskraefte voll, Angehoerige zur Haelfte (DEPENDENT_CONSUMPTION_RATIO)
            // Kleinbauern kaufen nur einen Bruchteil ihres Pakets am Markt (pop_types: consumption_mult 0,05); x Marktzugang
            if (loc !== null && wealth >= 1 && size > 0 && states[loc] !== undefined && known.dependentRatio !== null) {
              const c = (popWealth[states[loc]] = popWealth[states[loc]] || {});
              c[wealth] = (c[wealth] || 0) + (wf + known.dependentRatio * dep) * (known.consumptionMult?.[type] ?? 1) * accessOf(loc);
            }
            if (loc !== null && type && states[loc] !== undefined) {
              const byT = (popByType[states[loc]] = popByType[states[loc]] || {});
              const t = (byT[type] = byT[type] || { workforce: 0, size: 0, employed: 0, qualified: 0 });
              t.workforce += wf; t.size += size; t.employed += employed;
              // Qualifizierte fuer einen Beruf aus ANDEREN Berufen: koennten bei Einstellung aufsteigen
              if (qual) for (const [idx, v] of Object.entries(qual)) {
                const target = PT_ORDER[idx];
                if (!target || target === type) continue;
                const tt = (byT[target] = byT[target] || { workforce: 0, size: 0, employed: 0, qualified: 0 });
                tt.qualified += v;
              }
            }
            // Freie Arbeitskraefte je Staat: Arbeitslose (ohne Arbeitsplatz) + Subsistenz-Berufe (von Gebaeuden anwerbbar);
            // unbezahlte Berufe (Sklaven) lassen sich nicht ueber den Lohn anwerben
            if (loc === null || !type || known.unpaidTypes.has(type)) continue;
            const s = (statePop[loc] = statePop[loc] || { workforce: 0, unemployed: 0, subsistence: 0 });
            s.workforce += wf;
            if (known.subsistenceTypes.has(type)) s.subsistence += wf;
            else if (wp === null) s.unemployed += wf;
          }
          const h4 = k => (k === undefined ? null : "0x" + k.toString(16).padStart(4, "0"));
          diag.found.pops = { db: pdb.path, type: h4(K_PT), location: h4(K_LOC), workforce: h4(K_WF), dependents: h4(K_DEP),
            workplace: h4(K_WP), qualifications: h4(K_QUAL), wealth: h4(K_WEALTH), culture: h4(K_CULT),
            popNeeds: K_NEEDS === null ? null : { token: h4(K_NEEDS), states: Object.keys(stateNeeds).length,
              needsMatched: needIdx ? needIdx.filter(Boolean).length : 0, pops: needsHit, popsWithout: needsMiss } };
        }
      }
    }

    // 5c) Landesfarben, soweit im Save (dynamisch entstandene Laender): Bloecke "TAG"={ <Farbe>=rgb { r g b } ... }
    const colors = {};
    const rgbOf = v => {
      const kids = B.inner(v);
      for (let i = 0; i < kids.length - 1; i++) {
        if (kids[i].k !== null && !B.isOpen(kids[i].v) && B.U(kids[i].v) === 0x0243 && kids[i + 1].k === null && B.isOpen(kids[i + 1].v)) {
          const nums = B.inner(kids[i + 1].v).filter(x => B.isNum(x.v)).map(x => B.num(x.v));
          if (nums.length >= 3) return nums.slice(0, 3);
        }
      }
      return null;
    };
    for (const sec of top.list) {
      if (sec.k === null || !B.isOpen(sec.v) || sec.e - sec.v > 64 * 1024 * 1024) continue;
      for (const c of B.inner(sec.v)) {
        if (c.k === null || !B.isOpen(c.v) || c.e - c.v > 2 * 1024 * 1024) continue;
        const items = B.inner(c.v);
        const tagged = items.filter(x => x.k !== null && B.isStr(x.k) && TAG.test(B.str(x.k)) && B.isOpen(x.v));
        if (tagged.length < 1 || tagged.length < items.length / 2) continue;
        for (const x of tagged) { const rgb = rgbOf(x.v); if (rgb) colors[B.str(x.k)] = rgb; }
      }
    }

    // 5g) Kursverlauf des Weltmarkts: Block mit >= 30 Unterbloecken je Warennummer, jeder mit Datum, Zaehler und einem
    //     Ringspeicher aus Festkommawerten (Preise im Preisrahmen). Schreibposition = Zaehler mod Laenge.
    let priceHistory = null;
    if (known.goodsCost && known.goodsOrder) {
      const tryHistory = v => {
        const kids = B.inner(v).filter(c => c.k !== null && B.isNum(c.k) && B.isOpen(c.v));
        if (kids.length < 30) return null;
        const goods = {};
        let end = null, step = null, ok = 0;
        for (const c of kids) {
          const g = known.goodsOrder[B.num(c.k)];
          const base = known.goodsCost[g];
          if (!g || !base) continue;
          const f = B.inner(c.v);
          const list = f.find(x => x.k !== null && B.isOpen(x.v) && B.inner(x.v).length >= 12 && B.inner(x.v).every(i => i.k === null && B.U(i.v) === BT.FIX));
          const ints = f.filter(x => x.k !== null && B.isNum(x.v)).map(x => B.num(x.v));
          const date = ints.find(n => n >= HOURS_1836 && n <= HOURS_1836 + HOURS_YEAR * 200);
          const count = ints.find(n => n !== date && n >= 0 && n < 100000);
          if (!list || date === undefined || count === undefined) continue;
          const vals = B.inner(list.v).map(i => B.fix(i.v));
          const n = vals.length;
          const ordered = count < n ? vals.slice(0, count) : vals.slice(count % n).concat(vals.slice(0, count % n));
          const med = ordered.slice().sort((a, b) => a - b)[ordered.length >> 1];
          if (med >= base * 0.24 && med <= base * 1.76) ok++;
          goods[g] = ordered.map(x => Math.round(x * 100) / 100);
          end = date;
          if (count > 0) step = Math.round((date - HOURS_1836) / 24 / count);
        }
        // Abstand der Werte in Tagen (im Spiel woechentlich); Unplausibles faellt auf 7 zurueck
        return ok >= 30 ? { end: decodeDate(end), endHours: end, stepDays: step >= 1 && step <= 31 ? step : 7, goods } : null;
      };
      const visit = (v, depth) => {
        if (priceHistory || depth > 3) return;
        const h = tryHistory(v);
        if (h) { priceHistory = h; return; }
        for (const c of B.inner(v)) if (B.isOpen(c.v)) visit(c.v, depth + 1);
      };
      for (const sec of top.list) {
        if (priceHistory) break;
        // grosse Datenbanken (Gebaeude, Pops ...) ueberspringen: der Verlauf steckt in einem kleinen Abschnitt
        if (sec.k !== null && B.isOpen(sec.v) && sec.e - sec.v < 2e6) visit(sec.v, 0);
      }
      if (priceHistory) diag.found.priceHistory = { goods: Object.keys(priceHistory.goods).length, end: priceHistory.end, stepDays: priceHistory.stepDays };
    }

    // 5h) Militaer, am Inhalt erkannt:
    //     - Bataillone: Datenbank mit Typ "combat_unit_type_…", Land und Verweis auf den Verband,
    //     - Verbaende (Armeen und Flotten): die Datenbank, auf die dieser Verweis zeigt (mit Land),
    //     - Schiffe: Datenbank mit Verweis auf Verbaende und auf einen Entwurf; der Entwurf (auch verschachtelt
    //       gespeichert) traegt den Schiffstyp "ship_type_…",
    //     - Befehlshaber: Charakter mit demselben Verbands-Verweis wie die Bataillone (Vor- und Nachname).
    let military = null, shipsFound = false;
    try {
      const strOf = (v, prefix) => { for (const f of fieldsOf(v)) if (B.isStr(f.v) && B.str(f.v).startsWith(prefix)) return f; return null; };
      const keySet = db => new Set(db.entries.map(e => e.id));
      const hasStr = (v, prefix, depth) => B.inner(v).some(f => (B.isStr(f.v) && B.str(f.v).startsWith(prefix)) || (depth > 0 && B.isOpen(f.v) && hasStr(f.v, prefix, depth - 1)));
      let udb = null, K_UTYPE = null;
      for (const db of dbs) {
        const smp = sampleOf(db, 120);
        const hit = smp.map(e => strOf(e.v, "combat_unit_type_")).filter(Boolean);
        if (hit.length >= Math.max(1, smp.length * 0.8)) { udb = db; K_UTYPE = B.U(hit[0].k); break; }
      }
      if (udb && K_OWNER !== null) {
        // Verbands-Verweis: Zahlenfeld der Bataillone, dessen Werte Schluessel einer Datenbank mit Land-Feld sind
        let fdb = null, K_UFORM = null;
        const usmp = sampleOf(udb, 400);
        const numToks = tally();
        for (const e of usmp) for (const f of fieldsOf(e.v)) if (B.isNum(f.v) && B.U(f.k) !== K_OWNER) bump(numToks, B.U(f.k));
        for (const [k] of [...numToks].sort((a, b) => b[1] - a[1])) {
          const vals = usmp.map(e => fieldsOf(e.v).find(f => B.U(f.k) === k)).filter(Boolean).map(f => B.num(f.v));
          for (const db of dbs) {
            if (db === udb || db === bdb || db === cdb || db === sdb || db.entries.length < 2) continue;
            const ks = keySet(db);
            if (vals.filter(v => ks.has(v)).length < vals.length * 0.95) continue;
            const owned = sampleOf(db, 60).filter(e => fieldsOf(e.v).some(f => B.U(f.k) === K_OWNER && B.isNum(f.v))).length;
            if (owned < Math.min(60, db.entries.length) * 0.8) continue;
            // Gegenprobe: die verwiesenen Verbaende fuehren selbst Einheitentypen (Zusammensetzung); Zufallstreffer
            // in grossen Datenbanken mit fortlaufenden Nummern (z. B. Gesetze) fallen so heraus
            const byId = new Map(db.entries.map(e => [e.id, e]));
            const ref = [...new Set(vals)].filter(v => byId.has(v));
            if (ref.filter(v => hasStr(byId.get(v).v, "combat_unit_type_", 2)).length >= ref.length * 0.5) { fdb = db; K_UFORM = k; break; }
          }
          if (fdb) break;
        }
        if (fdb) {
          const numField = (v, k) => { const f = fieldsOf(v).find(x => B.U(x.k) === k && B.isNum(x.v)); return f ? B.num(f.v) : null; };
          const formations = {};
          for (const e of fdb.entries) formations[e.id] = { owner: numField(e.v, K_OWNER), units: {}, ships: {}, commander: null };
          for (const e of udb.entries) {
            const tf = fieldsOf(e.v).find(f => B.U(f.k) === K_UTYPE && B.isStr(f.v));
            const fid = numField(e.v, K_UFORM);
            if (!tf || fid === null || !formations[fid]) continue;
            const ty = B.str(tf.v), fm = formations[fid];
            fm.units[ty] = (fm.units[ty] || 0) + 1;
          }
          // Schiffe und Entwuerfe. Auf Flotten verweisen auch andere, kleine Datenbanken (z. B. Seeeinsaetze); deshalb
          // alle Kandidaten sammeln und den nehmen, dessen Eintraege auf Schiffsentwuerfe zeigen (groesster zuerst).
          const fkeys = keySet(fdb);
          let shipDb = null, K_SFORM = null;
          const shipCands = [];
          for (const db of dbs) {
            if (db === udb || db === fdb || db === bdb || db === cdb || db.entries.length < 2) continue;
            const smp = sampleOf(db, 200);
            if (smp.some(e => strOf(e.v, "combat_unit_type_"))) continue;
            const cnt = tally();
            for (const e of smp) for (const f of fieldsOf(e.v)) if (B.isNum(f.v) && fkeys.has(B.num(f.v))) bump(cnt, B.U(f.k));
            const k = best(cnt);
            // Nicht jedes Schiff muss einer Flotte zugeteilt sein (z. B. frisch gebaut); 60 % reichen, die Gegenprobe folgt
            if (k === undefined || cnt.get(k) < smp.length * 0.6) continue;
            // Schiffe gehoeren zu Verbaenden ohne Bataillone (Flotten)
            const refs = smp.map(e => numField(e.v, k)).filter(v => v !== null && formations[v]);
            if (refs.filter(v => !Object.keys(formations[v].units).length).length >= refs.length * 0.95) shipCands.push({ db, k });
          }
          shipCands.sort((a, b) => b.db.entries.length - a.db.entries.length);
          if (shipCands.length) {
            // Entwurfs-Datenbanken: Bloecke "<Zahl>={…}" (bis drei Ebenen tief), deren Eintraege einen Schiffstyp tragen
            const designDbs = [];
            const findType = (v, depth) => {
              for (const f of B.inner(v)) {
                if (f.k === null) continue;
                if (B.isStr(f.v) && B.str(f.v).startsWith("ship_type_")) return B.str(f.v);
                if (depth > 0 && B.isOpen(f.v)) { const t = findType(f.v, depth - 1); if (t) return t; }
              }
              return null;
            };
            const scan = (v, depth) => {
              const kids = B.inner(v);
              const keyed = kids.filter(c => c.k !== null && B.isNum(c.k) && B.isOpen(c.v));
              if (keyed.length >= 2 && keyed.length >= kids.length * 0.8) {
                const smp = keyed.slice(0, 40);
                if (smp.filter(c => findType(c.v, 1)).length >= smp.length * 0.8) {
                  const m = new Map();
                  for (const c of keyed) { const t = findType(c.v, 1); if (t) m.set(B.num(c.k), t); }
                  designDbs.push(m);
                }
                return;
              }
              if (depth <= 0) return;
              for (const c of kids) if (c.k !== null && !B.isNum(c.k) && B.isOpen(c.v)) scan(c.v, depth - 1);
            };
            for (const sec of top.list) if (sec.k !== null && B.isOpen(sec.v) && sec.e - sec.v < 2e7) scan(sec.v, 3);
            for (const cand of shipCands) {
              // Entwurfsfeld: Zahlenfeld der Schiffe, dessen Werte eine Entwurfs-Datenbank am besten abdeckt
              const ssmp = sampleOf(cand.db, 300);
              let bestCover = 0, K_DESIGN = null, types = null;
              const fieldsN = tally();
              for (const e of ssmp) for (const f of fieldsOf(e.v)) if (B.isNum(f.v) && B.U(f.k) !== cand.k) bump(fieldsN, B.U(f.k));
              for (const [k] of fieldsN) {
                const vals = ssmp.map(e => numField(e.v, k)).filter(v => v !== null);
                for (const m of designDbs) {
                  const cover = vals.filter(v => m.has(v)).length / Math.max(1, ssmp.length);
                  if (cover > bestCover) { bestCover = cover; K_DESIGN = k; types = m; }
                }
              }
              if (!types || bestCover < 0.9) continue;
              shipDb = cand.db; K_SFORM = cand.k;
              for (const e of shipDb.entries) {
                const fid = numField(e.v, K_SFORM), ty = types.get(numField(e.v, K_DESIGN));
                if (fid === null || !ty || !formations[fid]) continue;
                formations[fid].ships[ty] = (formations[fid].ships[ty] || 0) + 1;
              }
              diag.found.ships = { db: shipDb.path, ships: shipDb.entries.length, designCover: Math.round(bestCover * 1000) / 1000, candidates: shipCands.length };
              break;
            }
          }
          // Art des Verbands: Feld mit Token-Wert, das Armeen (mit Bataillonen) und Flotten (mit Schiffen) trennt
          const kindTok = tally();
          const withUnits = fdb.entries.filter(e => Object.keys(formations[e.id].units).length);
          const withShips = fdb.entries.filter(e => Object.keys(formations[e.id].ships).length);
          const tokOf = (v, k) => { const f = fieldsOf(v).find(x => B.U(x.k) === k); return f && !B.isOpen(f.v) && !B.isNum(f.v) && !B.isStr(f.v) ? B.U(f.v) : null; };
          let K_KIND = null, ARMY = null, FLEET = null;
          if (withUnits.length && withShips.length) {
            for (const f of fieldsOf(withUnits[0].v)) {
              const k = B.U(f.k), a = tokOf(withUnits[0].v, k), b = tokOf(withShips[0].v, k);
              if (a === null || b === null || a === b) continue;
              if (withUnits.every(e => tokOf(e.v, k) === a) && withShips.every(e => tokOf(e.v, k) === b)) { K_KIND = k; ARMY = a; FLEET = b; break; }
            }
          } else if (withUnits.length) {
            // Ohne erkannte Schiffe: Feld, in dem alle Armeen denselben Token tragen und die uebrigen Verbaende einen anderen
            for (const f of fieldsOf(withUnits[0].v)) {
              const k = B.U(f.k), a = tokOf(withUnits[0].v, k);
              if (a === null || !withUnits.every(e => tokOf(e.v, k) === a)) continue;
              const other = fdb.entries.map(e => tokOf(e.v, k)).filter(x => x !== null && x !== a);
              if (other.length && other.every(x => x === other[0])) { K_KIND = k; ARMY = a; FLEET = other[0]; break; }
            }
          }
          for (const e of fdb.entries) {
            const fm = formations[e.id];
            const t = K_KIND !== null ? tokOf(e.v, K_KIND) : null;
            fm.kind = Object.keys(fm.units).length ? "army" : Object.keys(fm.ships).length ? "fleet" : t === ARMY && t !== null ? "army" : t === FLEET && t !== null ? "fleet" : null;
          }
          // Befehlshaber: Eintraege einer anderen Datenbank mit dem Verbands-Verweis und zwei Namensfeldern
          for (const db of dbs) {
            if (db === udb || db === fdb || db === shipDb) continue;
            const smp = sampleOf(db, 200);
            if (!smp.length || smp.filter(e => fieldsOf(e.v).filter(f => B.isStr(f.v)).length >= 2).length < smp.length * 0.8) continue;
            let n = 0;
            for (const e of db.entries) {
              const fid = numField(e.v, K_UFORM);
              if (fid === null || !formations[fid]) continue;
              const names = fieldsOf(e.v).filter(f => B.isStr(f.v)).slice(0, 2).map(f => B.str(f.v));
              if (names.length === 2 && names.every(x => x.length && x.length < 40)) { formations[fid].commander = names.join(" "); n++; }
            }
            if (n) { diag.found.commanders = n; break; }
          }
          military = formations;
          shipsFound = !!shipDb;
          diag.found.military = { units: udb.path, formations: fdb.path, battalions: udb.entries.length,
            armies: Object.values(formations).filter(f => f.kind === "army").length, fleets: Object.values(formations).filter(f => f.kind === "fleet").length };
        }
      }
    } catch (err) { diag.militaryError = String(err && err.message || err); military = null; }

    // 6) Metadaten und Spieler.
    const meta = top.list[0] && B.isOpen(top.list[0].v) ? B.inner(top.list[0].v) : [];
    let version = null, date = null, playerTag = null, playthrough = null;
    const metaScan = list => {
      for (const f of list) {
        if (B.isStr(f.v)) {
          const s = B.str(f.v);
          if (!version && /^\d+\.\d+(\.\d+)*$/.test(s)) version = s;
          else if (!playthrough && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) playthrough = s;
          else if (!playerTag && TAG.test(s) && Object.values(countries).includes(s)) playerTag = s;
        } else if (!date && B.isNum(f.v)) {
          const h = B.num(f.v);
          if (h >= HOURS_1836 && h <= HOURS_1836 + HOURS_YEAR * 160) date = decodeDate(h);
        }
      }
    };
    metaScan(meta);
    metaScan(top.list.filter(f => f.k !== null && !B.isOpen(f.v)));
    // Spieler: zuerst Landesname (z. B. "Vereinigte Staaten von Amerika") oder Kuerzel aus den Metadaten,
    // sonst ein kleiner Abschnitt, dessen anonyme Bloecke ALLE die Form { <Land-ID> "<Spielername>" } haben (Spielerliste).
    let player = null;
    if (known.names) {
      for (const f of meta) {
        if (!B.isStr(f.v)) continue;
        const tag = known.names.get(B.str(f.v).toLowerCase());
        const id = tag && idOfTag(countries, states, tag);
        if (id !== undefined && id !== null && tag) { player = id; diag.found.player = "metaName"; break; }
      }
    }
    if (player === null && playerTag) {
      player = idOfTag(countries, states, playerTag) ?? null;
      if (player !== null) diag.found.player = "metaTag";
    }
    for (const sec of top.list) {
      if (player !== null) break;
      if (sec.k === null || !B.isOpen(sec.v) || sec.e - sec.v > 4096) continue;
      const blocks = B.inner(sec.v).filter(item => item.k === null && B.isOpen(item.v));
      if (!blocks.length) continue;
      const ids = blocks.map(item => {
        const f = B.inner(item.v).filter(c => c.k !== null);
        const id = f.find(c => B.isNum(c.v) && isCountry(B.num(c.v)));
        return id && f.some(c => B.isStr(c.v)) ? B.num(id.v) : null;
      });
      if (ids.every(x => x !== null)) { player = ids[0]; diag.found.player = "players"; }
    }

    const hex = k => (k === null || k === undefined ? null : "0x" + Number(k).toString(16).padStart(4, "0"));
    diag.found = { ...diag.found, buildings: bdb.path, countries: cdb.path, technology: tdb?.path || null, states: sdb.path,
      tokens: { building: hex(K_TYPE), production_methods: hex(K_PMS), state: hex(K_STATE), levels: hex(K_LEVELS),
        country: hex(K_OWNER), definition: hex(K_DEF), acquired_technologies: hex(K_ACQ),
        input_goods: hex(K_IN), output_goods: hex(K_OUT), staffed_levels: hex(K_STAFFED), throughput: hex(K_THRU), revenue: hex(K_REV) },
      revenueDispersion: K_REV === null ? null : Math.round(revScore * 1000) / 1000,
      finance: FIN ? { block: hex(FIN.block), reserves: hex(FIN.reserves), debt: hex(FIN.debt), credit: hex(FIN.credit), gdpHistory: hex(GDPK), gdpStepDays: gdpStep,
        income: hex(FIN.income), expenses: hex(FIN.expenses), listCheck: FIN.listCheck ?? null, interestSlot: FIN.interestSlot ?? null, countries: Object.keys(finance).length,
        prices: hex(FIN.prices), priceMaps: Object.keys(marketPrices).length } : null,
      staffingCheck: Math.round(staffMatch * 1000) / 1000,
      stateCoverage: Math.round(sCover * 1000) / 1000, buildingsRead: buildings.length };
    return { ok: true, kind: "binary", version, date, playthrough, player: player === null ? null : Number(player),
      countries, techs, states, stateNames, buildings, colors, marketOf, marketOwner, laws, statePop, popWealth, popByType, popGoods, finance, marketPrices, priceHistory, military, shipsFound, stateTrade, stateAccess, stateInfra, stateTradeCap, stateTradeUsed,
      goodsCost: known.goodsCost || null, diag };
  }

  // ---------- Klartext -> gemeinsames Format ----------
  function entriesOf(section) {
    if (!section) return [];
    const db = section.database && typeof section.database === "object" ? section.database : section;
    return Object.entries(db).filter(([k, v]) => /^\d+$/.test(k) && v && typeof v === "object");
  }
  function first(v) { return Array.isArray(v) ? v[0] : v; }
  function asList(v) {
    if (!v) return [];
    if (typeof v === "string") return [v];
    if (Array.isArray(v)) return v.flatMap(asList);
    return v._ || [];
  }

  /** Klartext-Warenfluss: verschachtelter Block mit Warennummern als Schluessel und value=Menge. */
  function textFlow(obj, goodsOrder) {
    const out = {};
    if (!obj || typeof obj !== "object" || !goodsOrder) return out;
    const stack = [first(obj)];
    while (stack.length) {
      const o = stack.pop();
      if (!o || typeof o !== "object") continue;
      for (const [k, v] of Object.entries(o)) {
        if (/^\d+$/.test(k) && v && typeof v === "object" && first(v).value !== undefined) {
          out[goodsOrder[k] || "good_" + k] = Number(first(first(v).value)) || 0;
        } else if (v && typeof v === "object" && k !== "_") stack.push(first(v));
      }
    }
    return out;
  }

  function analyzeText(tree, goodsOrder) {
    const diag = { kind: "text", topKeys: tree.__topKeys.slice(0, 80), sections: {} };
    for (const key of Object.keys(SECTIONS)) {
      const entries = entriesOf(tree[key]);
      diag.sections[key] = { present: key in tree, entries: entries.length,
        sampleKeys: entries.length ? Object.keys(entries[0][1]).slice(0, 20) : Object.keys(tree[key] || {}).slice(0, 20) };
    }
    const meta = tree.meta_data || {};
    const countries = Object.fromEntries(entriesOf(tree.country_manager).map(([id, e]) => [id, first(e.definition)]).filter(([, t]) => t));
    const techs = {};
    for (const [, e] of entriesOf(tree.technology)) {
      const c = first(e.country);
      if (c !== undefined) techs[c] = asList(e.acquired_technologies || e.researched_technologies);
    }
    const states = {};
    let stateAccess = null, stateInfra = null, stateTradeCap = null, stateTradeUsed = null;
    for (const [id, e] of entriesOf(tree.states)) {
      const c = first(e.country) ?? first(e.owner);
      if (c !== undefined) states[id] = c;
      // Marktzugang = min(1, Infrastruktur / Bedarf); ohne Bedarf fehlt das Feld
      const use = Number(first(e.infrastructure_usage)) || 0, inf = Number(first(e.infrastructure));
      if (e.infrastructure !== undefined) { stateAccess = stateAccess || {}; (stateInfra = stateInfra || {})[id] = [inf, use]; }
      if (use > 0 && inf >= 0 && inf < use) stateAccess[id] = inf / use;
      // Handelskapazitaet (seit 1.15): vorhanden und genutzt
      if (e.trade_capacity !== undefined) (stateTradeCap = stateTradeCap || {})[id] = Number(first(e.trade_capacity));
      if (e.trade_capacity_usage !== undefined) (stateTradeUsed = stateTradeUsed || {})[id] = Number(first(e.trade_capacity_usage));
    }
    const buildings = [];
    for (const [, b] of entriesOf(tree.building_manager)) {
      const type = first(b.building);
      const levels = Number(first(b.levels) ?? first(b.level)) || 0;
      const opt = k => (b[k] === undefined ? null : Number(first(b[k])));
      if (type && levels > 0) buildings.push({ type, state: first(b.state), levels, pms: asList(b.production_methods),
        input: textFlow(b.input_goods, goodsOrder), output: textFlow(b.output_goods, goodsOrder),
        staffed: opt("staffing") ?? 0, throughput: opt("throughput") ?? 1, revenue: opt("goods_sales"), cost: opt("goods_cost") ?? 0,
        profit: opt("profit_after_reserves"), cash: opt("cash_reserves"), shortage: opt("input_goods_shortage") ?? 0 });
    }
    const player = entriesOf(tree.player_manager).map(([, e]) => first(e.country)).filter(Boolean)[0] ?? null;
    if (!Object.keys(countries).length || !buildings.length) return { ok: false, error: "noPlayer", diag };
    return { ok: true, kind: "text", version: first(meta.version) || null, date: first(meta.game_date) || null,
      playthrough: first(tree.playthrough_id) || first(meta.playthrough_id) || null,
      player, countries, techs, states, stateAccess, stateInfra, stateTradeCap, stateTradeUsed, buildings, diag };
  }

  // ---------- Auswertung fuer ein Land ----------
  /** Laendernummer zu einem Kuerzel; gibt es das Kuerzel mehrfach (z. B. aufgeloeste Laender), die mit den meisten Staaten. */
  function idOfTag(countries, states, tag) {
    const ids = Object.keys(countries).filter(k => countries[k] === tag);
    if (ids.length < 2) return ids[0];
    const owned = id => Object.values(states || {}).filter(o => String(o) === String(id)).length;
    return ids.sort((a, b) => owned(b) - owned(a))[0];
  }

  /** Armeen und Flotten eines Landes (Typ -> Anzahl je Verband) plus Kurzuebersicht aller Laender. */
  function militaryFor(norm, id) {
    if (!norm.military) return null;
    const sum = m => Object.values(m || {}).reduce((a, v) => a + v, 0);
    const armies = [], fleets = [], byTag = {};
    for (const [fid, f] of Object.entries(norm.military)) {
      if (!f.kind) continue;
      const tag = norm.countries[f.owner];
      if (tag) {
        const c = byTag[tag] = byTag[tag] || { tag, armies: 0, battalions: 0, fleets: 0, ships: 0, units: {}, shipTypes: {} };
        const add = (into, m) => { for (const [k, v] of Object.entries(m || {})) into[k] = (into[k] || 0) + v; };
        if (f.kind === "army") { c.armies++; c.battalions += sum(f.units); add(c.units, f.units); } else { c.fleets++; c.ships += sum(f.ships); add(c.shipTypes, f.ships); }
      }
      // Verbaende jedes Landes (fuer die Ansicht per Klick auf ein Land in der Liste)
      const e = { id: Number(fid) & 0xffffff, commander: f.commander || null };
      const entry = f.kind === "army" ? { ...e, units: { ...f.units } } : { ...e, ships: { ...f.ships } };
      if (tag) (f.kind === "army" ? (byTag[tag].armyList = byTag[tag].armyList || []) : (byTag[tag].fleetList = byTag[tag].fleetList || [])).push(entry);
      if (String(f.owner) !== String(id)) continue;
      if (f.kind === "army") armies.push(entry); else fleets.push(entry);
    }
    const byId = (a, b) => a.id - b.id;
    const countries = Object.values(byTag).filter(c => c.battalions || c.ships);
    for (const c of countries) { c.armyList = (c.armyList || []).sort(byId); c.fleetList = (c.fleetList || []).sort(byId); }
    return { armies: armies.sort(byId), fleets: fleets.sort(byId), countries, shipsFound: norm.shipsFound !== false };
  }

  function forCountry(norm, tag) {
    const id = idOfTag(norm.countries, norm.states, tag);
    if (id === undefined) return null;
    const owned = new Set(Object.keys(norm.states).filter(s => String(norm.states[s]) === String(id)));
    const existing = {}, pmVotes = {}, produced = {}, consumed = {};
    const list = [];
    const acc = st => norm.stateAccess?.[st] ?? 1;
    for (const b of norm.buildings) {
      if (!owned.has(String(b.state))) continue;
      list.push({ type: b.type, state: b.state, stateName: norm.stateNames?.[b.state] || null, levels: b.levels,
        staffed: b.staffed ?? null, throughput: b.throughput ?? null, pms: b.pms, input: b.input || {}, output: b.output || {},
        revenue: b.revenue ?? null, cost: b.cost ?? null, profit: b.profit ?? null, cash: b.cash ?? null, shortage: b.shortage ?? null });
      existing[b.type] = (existing[b.type] || 0) + b.levels;
      // Marktauftraege: Herstellung und Verbrauch x Marktzugang des Staats (die Gebaeudeliste behaelt die echten Mengen)
      const a = acc(b.state);
      for (const [g, v] of Object.entries(b.output || {})) produced[g] = (produced[g] || 0) + v * a;
      for (const [g, v] of Object.entries(b.input || {})) consumed[g] = (consumed[g] || 0) + v * a;
      const key = b.pms.slice().sort().join("|");
      if (key) { const v = (pmVotes[b.type] = pmVotes[b.type] || {}); v[key] = (v[key] || 0) + b.levels; }
    }
    const pms = {};
    for (const [type, votes] of Object.entries(pmVotes)) pms[type] = Object.entries(votes).sort((a, b) => b[1] - a[1])[0][0].split("|");
    const hasFlows = Object.keys(produced).length + Object.keys(consumed).length > 0;
    // Freie Arbeitskraefte je eigenem Staat: Arbeitslose + Bauern (Subsistenz, von Fabriken anwerbbar); ohne Sklaven
    const population = {};
    for (const st of owned) {
      const p = norm.statePop?.[st];
      if (!p) continue;
      population[st] = { stateName: norm.stateNames?.[st] || null, workforce: Math.round(p.workforce),
        unemployed: Math.round(p.unemployed), subsistence: Math.round(p.subsistence || 0), available: Math.round(p.unemployed + (p.subsistence || 0)) };
    }
    let finance = null;
    if (norm.finance && Object.keys(norm.finance).length) {
      const r2 = x => (x === null || x === undefined ? null : Math.round(x));
      finance = [];
      for (const t of new Set(Object.values(norm.countries))) {
        const cid = idOfTag(norm.countries, norm.states, t);
        const f = norm.finance[cid];
        if (f) finance.push({ tag: t, gdp: r2(f.gdp), gdpChange: r2(f.gdpChange), reserves: r2(f.reserves), debt: r2(f.debt), credit: r2(f.credit),
          income: r2(f.income), expenses: r2(f.expenses), balance: r2(f.balance),
          incomeItems: f.incomeItems ? f.incomeItems.map(r2) : null, expenseItems: f.expenseItems ? f.expenseItems.map(r2) : null });
      }
    }
    // Handel der Handelszentren aus dem Save (Einfuhr negativ, Ausfuhr positiv): eigenes Land und ganzer Markt, x Marktzugang
    let savedTrade = null;
    const mk = norm.marketOf?.[id];
    const inMarket = st => mk !== undefined && norm.states[st] !== undefined && norm.marketOf?.[norm.states[st]] === mk;
    if (norm.stateTrade && Object.keys(norm.stateTrade).length) {
      const add = (into, m, a) => { for (const [g, v] of Object.entries(m)) into[g] = Math.round(((into[g] || 0) + v * a) * 10) / 10; };
      const country = {}, market = {};
      for (const [st, m] of Object.entries(norm.stateTrade)) {
        if (owned.has(String(st))) add(country, m, acc(st));
        if (inMarket(st)) add(market, m, acc(st));
      }
      savedTrade = { country, market };
    }
    // Marktzugang: eigene Staaten unter 100 % (aufsteigend) und Anzahl im ganzen Markt; null, wenn der Save ihn nicht hergibt
    let access = null;
    if (norm.stateAccess) {
      const pct = x => Math.round(x * 1000) / 1000;
      const states = Object.entries(norm.stateAccess).filter(([st]) => owned.has(String(st)))
        .map(([st, a]) => ({ state: Number(st), stateName: norm.stateNames?.[st] || null, access: pct(a) })).sort((x, y) => x.access - y.access);
      const marketStates = Object.keys(norm.states).filter(inMarket);
      // je eigenem Staat fuer die Uebersicht Marktzugang: Infrastruktur, Bedarf, Zugang; Handelskapazitaet und Handel (Mengen,
      // negativ = Einfuhr) der Handelszentren
      const r1 = x => Math.round(x * 10) / 10;
      const list = [...owned].filter(st => norm.stateInfra?.[st]).map(st => {
        const [infra, usage] = norm.stateInfra[st], tr = norm.stateTrade?.[st];
        return { state: Number(st), stateName: norm.stateNames?.[st] || null, infra, usage, access: pct(acc(st)),
          ...(norm.stateTradeCap?.[st] !== undefined ? { tradeCap: norm.stateTradeCap[st] } : {}),
          ...(norm.stateTradeUsed?.[st] ? { tradeUsed: norm.stateTradeUsed[st] } : {}),
          ...(tr ? { trade: Object.fromEntries(Object.entries(tr).filter(([, v]) => Math.abs(v) >= 0.05).map(([g, v]) => [g, r1(v)])) } : {}) };
      });
      access = { states, owned: owned.size, marketStates: marketStates.length, marketBelow: marketStates.filter(st => acc(st) < 1).length,
        list, tradeCapacity: !!norm.stateTradeCap };
    }
    return { country: tag, research: norm.techs[id] || [], existing, pms, flows: hasFlows ? { produced, consumed } : null, buildings: list, finance, savedTrade, access,
      priceHistory: norm.priceHistory || null,
      population: Object.keys(population).length ? population : null,
      laws: norm.laws?.[id] || null, world: worldFor(norm, id), military: militaryFor(norm, id),
      popTypes: norm.popByType?.[id] ? Object.fromEntries(Object.entries(norm.popByType[id]).map(([k, v]) =>
        [k, { workforce: Math.round(v.workforce), size: Math.round(v.size), employed: Math.round(v.employed), qualified: Math.round(v.qualified || 0) }])) : null };
  }

  /**
   * Weltmarkt aus den Gebaeuden ALLER Laender: Herstellung und Gebaeudeverbrauch je Ware weltweit und im Markt des Landes,
   * dazu je Ware die Laender mit dem groessten Ueberschuss bzw. Engpass (laut Gebaeudebilanz). Alle Mengen als
   * Marktauftraege: je Staat x Marktzugang, wie im Marktfenster des Spiels.
   */
  function worldFor(norm, playerId) {
    if (!norm.buildings.some(b => b.output && Object.keys(b.output).length)) return null;
    const per = {}; // Land -> {p:{}, c:{}}
    const priceSamples = {}; // Ware -> {m: [], w: []}
    const marketSamples = {}; // Markt -> Ware -> [Umsatz/Menge]
    const market = norm.marketOf && norm.marketOf[playerId] !== undefined ? norm.marketOf[playerId] : null;
    const acc = st => norm.stateAccess?.[st] ?? 1;
    for (const b of norm.buildings) {
      const c = norm.states[b.state];
      if (c === undefined) continue;
      // Marktauftraege: x Marktzugang des Staats; Preisproben (Umsatz je Menge) mit den echten Mengen
      const e = (per[c] = per[c] || { p: {}, c: {} }), a = acc(b.state);
      for (const [g, v] of Object.entries(b.output || {})) e.p[g] = (e.p[g] || 0) + v * a;
      for (const [g, v] of Object.entries(b.input || {})) e.c[g] = (e.c[g] || 0) + v * a;
      const outs = Object.entries(b.output || {}).filter(([, v]) => v > 1);
      if (b.revenue > 0 && outs.length === 1) {
        const [g, v] = outs[0];
        const s = (priceSamples[g] = priceSamples[g] || { m: [], w: [] });
        s.w.push(b.revenue / v);
        if (market !== null && norm.marketOf[c] === market) s.m.push(b.revenue / v);
        const mid = norm.marketOf?.[c];
        if (mid !== undefined) { const ms = (marketSamples[mid] = marketSamples[mid] || {}); (ms[g] = ms[g] || []).push(b.revenue / v); }
      }
    }
    const median = a => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return Math.round(s[s.length >> 1] * 100) / 100; };
    const members = market === null ? [] : Object.keys(norm.marketOf).filter(c => norm.marketOf[c] === market);
    const goods = {};
    const r1 = x => Math.round(x * 10) / 10;
    // Je Land: Herstellung und Gebaeudeverbrauch, dazu der Konsum der Bevoelkerung (aus den Kaufgewichten im Save).
    // Ueberschuss/Engpass je Land = Herstellung - Gebaeude - Bevoelkerung (ohne Handel: wer koennte liefern, wer braucht Zufuhr)
    for (const [c, e] of Object.entries(per)) {
      const inMarket = members.includes(String(c));
      const pg = norm.popGoods?.[c] || {};
      for (const g of new Set([...Object.keys(e.p), ...Object.keys(e.c), ...Object.keys(pg)])) {
        const s = (goods[g] = goods[g] || { wp: 0, wc: 0, wpop: 0, mp: 0, mc: 0, mpop: 0, net: [] });
        const p = e.p[g] || 0, q = e.c[g] || 0, pop = pg[g] || 0;
        s.wp += p; s.wc += q; s.wpop += pop;
        if (inMarket) { s.mp += p; s.mc += q; s.mpop += pop; }
        if (norm.countries[c] && Math.abs(p - q - pop) >= 1) s.net.push([norm.countries[c], p - q - pop, p]);
      }
    }
    // Handel eines Markts mit anderen Maerkten (Handelszentren der Mitglieder; negativ = Einfuhr)
    const tradeOfMarket = ids => {
      const set = new Set(ids.map(String)), out = {};
      for (const [st, m] of Object.entries(norm.stateTrade || {})) {
        if (!set.has(String(norm.states[st]))) continue;
        for (const [g, v] of Object.entries(m)) out[g] = (out[g] || 0) + v * acc(st);
      }
      return Object.fromEntries(Object.entries(out).filter(([, v]) => Math.abs(v) >= 0.05).map(([g, v]) => [g, Math.round(v * 10) / 10]));
    };
    const mtrade = tradeOfMarket(members);
    for (const g of Object.keys(mtrade)) goods[g] = goods[g] || { wp: 0, wc: 0, wpop: 0, mp: 0, mc: 0, mpop: 0, net: [] };
    // Gespeicherter Marktpreis (Karte eines Marktmitglieds) geht vor. Fehlt er (z. B. grosse Maerkte wie der britische),
    // wird geschaetzt: gespeicherter Weltmarkt-Kurs x (Umsatz/Menge im Markt) / (Umsatz/Menge weltweit). Die Verzerrung
    // der Umsatz-Schaetzung kuerzt sich so heraus.
    const pmOwner = [playerId, ...members].find(c => norm.marketPrices?.[c]);
    const stored = pmOwner !== undefined ? norm.marketPrices[pmOwner] : null;
    const allMarkets = Object.values(norm.marketPrices || {});
    const worldLast = g => { const l = norm.priceHistory?.goods?.[g]; return l && l.length ? l[l.length - 1] : null; };
    const estimate = (mid, g) => {
      const mm = median(marketSamples[mid]?.[g] || []), ww = median(priceSamples[g]?.w || []), wl = worldLast(g);
      if (!(mm && ww && wl)) return null;
      // im Preisrahmen des Spiels halten (Grundpreis -75 % ... +75 %); typische Abweichung der Schaetzung ~25 %
      const base = norm.goodsCost?.[g] || null;
      const est = wl * mm / ww;
      return Math.round((base ? Math.max(base * 0.25, Math.min(base * 1.75, est)) : est) * 100) / 100;
    };
    const out = {};
    for (const [g, s] of Object.entries(goods)) {
      const byNet = s.net.slice().sort((a, b) => b[1] - a[1]);
      out[g] = { wp: r1(s.wp), wc: r1(s.wc), mp: r1(s.mp), mc: r1(s.mc),
        ...(norm.popGoods ? { wpop: r1(s.wpop), mpop: r1(s.mpop) } : {}), ...(mtrade[g] ? { mtrade: r1(mtrade[g]) } : {}),
        price: stored?.[g] ?? (market !== null ? estimate(market, g) : null) ?? median(priceSamples[g]?.m || []),
        priceSource: stored?.[g] !== undefined ? "market" : "estimate",
        // Schaetzung aus Umsatz/Menge (fuer Verhaeltnisse wie lokaler Preis / Marktpreis; absolut ungenau)
        priceEstimate: median(priceSamples[g]?.m || []),
        worldPrice: median(allMarkets.map(m => m[g]).filter(v => v !== undefined)) ?? median(priceSamples[g]?.w || []),
        surplus: byNet.filter(x => x[1] > 0).slice(0, 5).map(([tag, n]) => [tag, r1(n)]),
        shortage: byNet.filter(x => x[1] < 0).slice(-5).reverse().map(([tag, n]) => [tag, r1(n)]),
        producers: s.net.slice().sort((a, b) => b[2] - a[2]).slice(0, 5).map(([tag, , p]) => [tag, r1(p)]) };
    }
    // Verbraucher je Wohlstandsstufe (fuer die Schaetzung des Bevoelkerungskonsums): Summe ueber Laender
    const sumWealth = ids => {
      const out = {};
      for (const c of ids) for (const [w, v] of Object.entries(norm.popWealth?.[c] || {})) out[w] = (out[w] || 0) + v;
      return Object.fromEntries(Object.entries(out).map(([w, v]) => [w, Math.round(v)]));
    };
    const popWealth = norm.popWealth && Object.keys(norm.popWealth).length
      ? { country: sumWealth([String(playerId)]), market: sumWealth(members), world: sumWealth(Object.keys(norm.popWealth)) } : null;
    // Konsum der Bevoelkerung aus den Kaufgewichten im Save (Menge je Ware pro Woche): Summe ueber Laender
    const sumGoods = ids => {
      const out = {};
      for (const c of ids) for (const [g, v] of Object.entries(norm.popGoods?.[c] || {})) out[g] = (out[g] || 0) + v;
      return Object.fromEntries(Object.entries(out).filter(([, v]) => v >= 0.05).map(([g, v]) => [g, r1(v)]));
    };
    const popGoods = norm.popGoods && Object.keys(norm.popGoods).length
      ? { country: sumGoods([String(playerId)]), market: sumGoods(members), world: sumGoods(Object.keys(norm.popGoods)) } : null;
    // Alle Maerkte (fuer "fremde Maerkte" in der Boerse): Mitglieder, gespeicherte Kurse, Angebot/Nachfrage der Gebaeude
    const markets = [];
    if (norm.marketOf) {
      const byMarket = {};
      for (const [c, m] of Object.entries(norm.marketOf)) (byMarket[m] = byMarket[m] || []).push(c);
      const round = m => Object.fromEntries(Object.entries(m).filter(([, v]) => v >= 0.05).map(([g, v]) => [g, r1(v)]));
      for (const [m, cs] of Object.entries(byMarket)) {
        const leader = cs.find(c => norm.marketPrices?.[c]);
        const sup = {}, dem = {};
        for (const c of cs) {
          const e = per[c];
          if (!e) continue;
          for (const [g, v] of Object.entries(e.p)) sup[g] = (sup[g] || 0) + v;
          for (const [g, v] of Object.entries(e.c)) dem[g] = (dem[g] || 0) + v;
        }
        const tags = cs.map(c => norm.countries[c]).filter(Boolean);
        if (!tags.length || (!leader && !Object.keys(sup).length)) continue;
        // Marktfuehrer: Mitglied mit Kurskarte, sonst das Mitglied mit den meisten Gebaeudestufen
        const lvl = c => norm.buildings.reduce((a, b) => a + (String(norm.states[b.state]) === String(c) ? b.levels : 0), 0);
        const owner = norm.marketOwner?.[m];
        const head = owner !== undefined && cs.includes(String(owner)) ? String(owner) : leader ?? (cs.length > 1 ? cs.slice().sort((a, b) => lvl(b) - lvl(a))[0] : cs[0]);
        const prices = leader ? norm.marketPrices[leader]
          : Object.fromEntries(Object.keys(sup).concat(Object.keys(dem)).map(g => [g, estimate(m, g)]).filter(([, p]) => p));
        if (!Object.keys(prices).length) continue;
        markets.push({ id: Number(m), leader: norm.countries[head], members: tags, own: String(m) === String(market),
          prices, estimated: !leader, supply: round(sup), demand: round(dem), popWealth: popWealth ? sumWealth(cs) : null,
          popGoods: popGoods ? sumGoods(cs) : null, trade: tradeOfMarket(cs) });
      }
    }
    return { goods: out, marketMembers: members.map(c => norm.countries[c]).filter(Boolean), countries: Object.keys(per).length, markets, popWealth, popGoods };
  }

  /** Laender mit eigenen Gebaeuden, nach Gesamtstufen sortiert (fuer die Auswahl "Welches Land spielst du?"). */
  function countryList(norm) {
    const levels = {};
    for (const b of norm.buildings) {
      const c = norm.states[b.state];
      if (c === undefined) continue;
      const tag = norm.countries[c];
      if (tag) levels[tag] = (levels[tag] || 0) + b.levels;
    }
    return Object.entries(levels).sort((a, b) => b[1] - a[1]).map(([tag, lv]) => ({ tag, levels: lv }));
  }

  /**
   * Was der Leser aus den Spieldaten wissen muss (data/gamedata.json): Namen von Gebaeuden, Verfahren, Technologien,
   * Laendern, Warennummern und -preise, Berufe, Beduerfnisse, Kaufpakete und Defines. Eine Quelle fuer App und Tests.
   */
  function knownFromData(data) {
    const methods = data.methods || {};
    return {
      buildings: new Set(Object.keys(data.buildings || {})), methods: new Set(Object.keys(methods)), techs: new Set(Object.keys(data.techs || {})),
      names: new Map(Object.entries(data.countries || {}).flatMap(([tag, c]) => [[String(c.de).toLowerCase(), tag], [String(c.en).toLowerCase(), tag]])),
      goodsOrder: data.goodsOrder || null,
      goodsCost: Object.fromEntries(Object.entries(data.goods || {}).map(([g, x]) => [g, x.cost || 0])),
      // Handel: Menge je Einheit Handelskapazitaet je Ware und Aenderung durch das Verfahren des Handelszentrums
      tradedQuantity: Object.fromEntries(Object.entries(data.goods || {}).filter(([, x]) => x.tradedQuantity).map(([g, x]) => [g, x.tradedQuantity])),
      tradeQuantityMult: Object.fromEntries(Object.entries(methods).filter(([, m]) => m.tradeQuantityMult).map(([k, m]) => [k, m.tradeQuantityMult])),
      tradeCapacity: Object.fromEntries(Object.entries(methods).filter(([, m]) => m.tradeCapacity).map(([k, m]) => [k, m.tradeCapacity])),
      outputsOf: pms => new Set(pms.flatMap(pm => Object.keys(methods[pm]?.out || {}))),
      baseOutput: pms => {
        const o = {};
        for (const pm of pms) for (const [g, v] of Object.entries(methods[pm]?.out || {})) o[g] = (o[g] || 0) + v;
        return o;
      },
      popTypes: Object.keys(data.popTypes || {}),
      // Subsistenz-Berufe (koennen nicht arbeitslos werden: Kleinbauern) und unbezahlte (Lohngewicht 0: Sklaven)
      subsistenceTypes: Object.keys(data.popTypes || {}).filter(k => data.popTypes[k].unemployment === false),
      unpaidTypes: Object.keys(data.popTypes || {}).filter(k => data.popTypes[k].wageWeight === 0),
      consumptionMult: Object.fromEntries(Object.entries(data.popTypes || {}).map(([k, p]) => [k, p.consumptionMult ?? 1])),
      dependentRatio: data.defines?.dependentConsumptionRatio,
      popNeeds: data.popNeeds ? Object.fromEntries(Object.entries(data.popNeeds).map(([k, v]) => [k, v.entries.map(e => e.goods)])) : null,
      buyPackages: data.buyPackages || null,
      popSizePackage: data.defines?.popSizePackage,
      // alle Gebaeudetypen des Spiels (auch ohne Warenausstoss): Unbekanntes im Save stammt aus Mods oder einer anderen Version
      buildingTypes: new Set(data.buildingTypes || []),
      // Infrastrukturbedarf je Stufe und Gebaeudetyp (alle Typen, ohne Subsistenz): Erkennen des Bedarfsfelds je Staat
      infraUsage: data.infraUsage && Object.keys(data.infraUsage).length ? data.infraUsage : null,
    };
  }

  const ANY = () => true;
  function knownSets(known) {
    const wrap = (set, re) => (set ? (s => set.has(s)) : (s => re.test(s)));
    return {
      buildings: wrap(known?.buildings, /^building_/),
      methods: wrap(known?.methods, /^(pm_|default_)/),
      techs: known?.techs ? (s => known.techs.has(s)) : ANY,
      names: known?.names || null, // Map: Landesname (klein) -> Kuerzel
      goodsOrder: known?.goodsOrder || null, // Warennummer -> Warencode
      goodsCost: known?.goodsCost || null, // Warencode -> Grundpreis
      tradedQuantity: known?.tradedQuantity && Object.keys(known.tradedQuantity).length ? known.tradedQuantity : null, // Ware -> Menge je Kapazitaet
      tradeQuantityMult: known?.tradeQuantityMult || null, // Verfahren -> Aenderung der gehandelten Menge
      tradeCapacity: known?.tradeCapacity && Object.keys(known.tradeCapacity).length ? known.tradeCapacity : null, // Verfahren -> Handelskapazitaet je Stufe
      outputsOf: known?.outputsOf || null, // PM-Liste -> Set der Erzeugnisse
      baseOutput: known?.baseOutput || null, // PM-Liste -> {Ware: Grundausstoss je Stufe}
      consumptionMult: known?.consumptionMult || null, // Beruf -> Anteil des Kaufpakets, der am Markt gekauft wird
      dependentRatio: known?.dependentRatio ?? null, // common/defines: DEPENDENT_CONSUMPTION_RATIO
      popTypes: known?.popTypes || null, // Liste der Berufe (Schluessel aus common/pop_types)
      subsistenceTypes: new Set(known?.subsistenceTypes || []), unpaidTypes: new Set(known?.unpaidTypes || []),
      popNeeds: known?.popNeeds || null, // Beduerfnis -> Liste der Waren (Zuordnung der pop_needs-Eintraege im Save)
      buyPackages: known?.buyPackages || null, // Wohlstand -> {Beduerfnis: Wert je popSizePackage Verbraucher}
      popSizePackage: known?.popSizePackage ?? null, // common/defines: POP_SIZE_PACKAGE
      infraUsage: known?.infraUsage || null, // Gebaeudetyp -> Infrastrukturbedarf je Stufe
    };
  }

  /**
   * Liest einen Spielstand. opts: {inflate, known: {buildings, methods, techs: Set}, preferTag}
   * Ergebnis: {ok, kind, version, date, playthrough, country, research, existing, pms, countries: [{tag, levels}],
   *            forCountry(tag), diag}
   */
  /** Wie readUnchecked, wirft aber nie: kaputte oder halb geschriebene Dateien ergeben {ok: false, error}. */
  async function read(bytes, opts = {}) {
    try {
      return await readUnchecked(bytes, opts);
    } catch (err) {
      // Mit Paradox-Kopfzeile, aber kaputter ZIP/Deflate-Daten: meist wird die Datei gerade noch geschrieben
      const error = err instanceof RangeError || readHeader(bytes) ? "truncated" : "zip";
      return { ok: false, error, diag: { exception: String(err?.message || err).slice(0, 200) } };
    }
  }

  /**
   * Inhalte des Saves, die die Spieldaten des Atlas nicht kennen (Mods oder eine andere Spielversion):
   * Gebaeudetypen, Produktionsverfahren, Technologien. {} = alles bekannt, null = ohne Spieldaten nicht pruefbar.
   */
  function unknownContent(norm, known) {
    if (!known) return null;
    const out = {};
    const check = (key, set, values) => {
      if (!set?.size) return;
      const list = [...new Set(values)].filter(v => v && !set.has(v)).sort();
      if (list.length) out[key] = list;
    };
    check("buildings", known.buildingTypes, norm.buildings.map(b => b.type));
    check("methods", known.methods, norm.buildings.flatMap(b => b.pms || []));
    check("techs", known.techs, Object.values(norm.techs || {}).flat());
    return out;
  }

  /**
   * Spielversion eines Saves gegen den Datenstand des Atlas, nach Haupt- und Nebenversion ("1.16.0" gegen "1.15.3"):
   * "newer" | "older" | null (gleich oder unbekannt). Patch-Staende aendern die Spieldaten kaum und zaehlen nicht.
   */
  function versionGap(saveVersion, dataVersion) {
    const parts = v => String(v || "").split(".").slice(0, 2).map(Number);
    const [a, b] = [parts(saveVersion), parts(dataVersion)];
    if (a.length < 2 || b.length < 2 || [...a, ...b].some(x => !Number.isFinite(x))) return null;
    const d = a[0] - b[0] || a[1] - b[1];
    return d > 0 ? "newer" : d < 0 ? "older" : null;
  }

  async function readUnchecked(bytes, opts = {}) {
    const { kind, body, header } = await extractBody(bytes, opts.inflate);
    const norm = kind === "binary" ? analyzeBinary(body, knownSets(opts.known))
      : analyzeText(parse(new TextDecoder("utf-8").decode(body)), opts.known?.goodsOrder);
    norm.diag.header = header ? { flags: header.flags.toString(16).padStart(4, "0"), metaSize: header.metaSize } : null;
    if (!norm.ok) return norm;
    const list = countryList(norm);
    const detected = norm.player !== null && norm.player !== undefined ? norm.countries[norm.player] : null;
    const tag = (opts.preferTag && list.some(c => c.tag === opts.preferTag) ? opts.preferTag : null) || detected || list[0]?.tag || null;
    const summary = tag ? forCountry(norm, tag) : null;
    const unknown = unknownContent(norm, opts.known);
    if (unknown) norm.diag.unknown = Object.fromEntries(Object.entries(unknown).map(([k, l]) => [k, { n: l.length, first: l.slice(0, 10) }]));
    return {
      ok: true, kind: norm.kind, version: norm.version, date: norm.date, playthrough: norm.playthrough, unknown,
      detected, countries: list, ...summary, forCountry: t => forCountry(norm, t), diag: norm.diag, colors: norm.colors || {},
    };
  }

  const api = { read, versionGap, knownFromData, extractBody, parse, analyzeText, analyzeBinary, createBinaryReader, decodeDate, looksBinary, zipEntries, findZipStart, readHeader };
  root.V3 = root.V3 || {};
  root.V3.savegame = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
