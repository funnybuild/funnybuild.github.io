#!/usr/bin/env node
// Pre-flight check of the offline GIS data for the aerial-only Seoul-Incheon corridor. DRAFT. No npm packages; Node 22.2 or later.
//   node scripts/check_seoul_gis.mjs --manifest <corridor.json> [--out <report.json>] [--fill <heights.ndjson>]
//   node scripts/check_seoul_gis.mjs --self-test
// Exit code: 0 passed, 1 a rule is broken, 2 the input cannot be read, 3 nothing is broken but a layer is still missing.
// It never changes a source. Heights that it fills in go to the file of --fill. The manifest is described in docs/seoul-aerial-pipeline.md.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';

const RULES = {
  height: { min: 2, max: 600, floor: 3.0, parapet: 0.6, perFloor: [2.2, 6.0], maxFloors: 130, slimArea: 40, slimHeight: 50, near: 250, atLeast: 3, clip: [4, 45] },
  // Footprint in square metres -> height, when neither the record nor the neighbours say anything.
  fallback: [[150, 7], [600, 12], [3000, 15], [Infinity, 10]],
  road: { share: 0.1 },
  ground: { tolerance: 1.0, seat: 0.5, water: -0.25, low: -10, high: 1950, spike: 150, ribbon: 1.5 },
  zoneBuffer: 800
};
const CONTRACT = { ground_m: 12.8, delta_status: 'loaded', fallback: false, baseline_ms: 4.7, budget_ms: 5.5, max_drift_ms: 0.35 };
const LICENCES = new Set(['ODbL-1.0', 'KOGL-1', 'Copernicus-DEM', 'CC-BY-4.0', 'CC0-1.0', 'MIT', 'self-made']);
// Names only: a file that matches is never opened.
const BLOCKED = [
  ['restricted_photo', /ngi{2}[_-]?25|NGII_local|T_NGII[_]|Local[A]erial|Cover_Photo|(^|[/\\])LOCAL_ONLY\.txt$/i],
  ['restricted_photo', /(?<!\d)3[5-7]\d{6}(?!\d)[^/\\]*\.(tiff?|xml|zip|tfw|png|jpe?g)$/i],
  ['local_capture', /(^|[/\\])(Saved[^/\\]*|screenshots?|shots(-real)?|captures?|pictures[^/\\]*)([/\\]|$)|HighresScreenshot|ThisPC|this_pc/i],
  ['paid_asset', /(^|[/\\_ -])(megascans?|quixel|fab(library)?|market[p]lace|twinmotion|kitbash(3d)?|turbosquid|cgtrader)([/\\_. -]|$)/i],
  ['out_of_scope', /crosswalk|traffic[_-]?(light|signal)|(^|[/\\_])(vehicles?|cars?|traffic)([/\\_.]|$)|interior[_-]?(map|cube|parallax)|window[_-]?(procedural|interior)/i]
];
const LINK = /ngi{2}25|NGII_local|T_NGII[_]|Local[A]erial|_ThisPC/i;
const ROAD = { motorway: 11, trunk: 10, primary: 9, secondary: 7.5, tertiary: 5.5 };

class InputError extends Error {}
const median = list => { const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const number = v => { const m = typeof v === 'number' ? v : /^\s*(\d+(\.\d+)?)\s*m?\s*$/i.exec(String(v ?? ''))?.[1]; return m === undefined ? NaN : Number(m); };
const blockedBy = name => BLOCKED.filter(([, re]) => re.test(name)).map(([why]) => why);

// East and south of the origin in metres: the transverse Mercator of Tools/BakeMapPacks.py (on_map), so results line up with the map packs.
function projector([lon0, lat0]) {
  const f = 1 / 298.257223563, n = f / (2 - f), mer = 6378137 / (1 + n) * (1 + n * n / 4);
  const a = [n / 2 - 2 / 3 * n ** 2 + 5 / 16 * n ** 3, 13 / 48 * n ** 2 - 0.6 * n ** 3, 61 / 240 * n ** 3];
  const c = 2 * Math.sqrt(n) / (1 + n), rad = Math.PI / 180;
  const forward = (lon, lat) => {
    const s = Math.sin(lat * rad), t = Math.sinh(Math.atanh(s) - c * Math.atanh(c * s)), d = (lon - lon0) * rad;
    const xi = Math.atan2(t, Math.cos(d)), eta = Math.asinh(Math.sin(d) / Math.hypot(t, Math.cos(d)));
    let north = xi, east = eta;
    a.forEach((k, j) => { const m = 2 * (j + 1); north += k * Math.sin(m * xi) * Math.cosh(m * eta); east += k * Math.cos(m * xi) * Math.sinh(m * eta); });
    return [mer * east, mer * north];
  };
  const base = forward(lon0, lat0)[1];
  return (lon, lat) => { const [e, north] = forward(lon, lat); return [e, base - north]; };
}

function inside(ring, x, z) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[j];
    if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) hit = !hit;
  }
  return hit;
}
function toSegment(x, z, [ax, az], [bx, bz]) {
  const dx = bx - ax, dz = bz - az, t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / Math.max(dx * dx + dz * dz, 1e-9)));
  return Math.hypot(x - ax - t * dx, z - az - t * dz);
}
const toRing = (ring, x, z) => inside(ring, x, z) ? 0 : ring.reduce((best, p, i) => Math.min(best, toSegment(x, z, p, ring[(i + 1) % ring.length])), Infinity);
const areaOf = ring => Math.abs(ring.reduce((sum, [x, z], i) => { const [u, v] = ring[(i + 1) % ring.length]; return sum + x * v - u * z; }, 0)) / 2;

// Points of a 7 x 7 grid that stand on the building.
function samples(b) {
  const out = [], n = 7;
  if (b.box) {
    const { w, d, yaw } = b.box, c = Math.cos(yaw), s = Math.sin(yaw);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const u = (i / (n - 1) - 0.5) * w, v = (j / (n - 1) - 0.5) * d;
      out.push([b.x + c * u - s * v, b.z + s * u + c * v]);
    }
    return out;
  }
  const xs = b.ring.map(p => p[0]), zs = b.ring.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = x0 + (i + 0.5) / n * (x1 - x0), z = z0 + (j + 0.5) / n * (z1 - z0);
    if (inside(b.ring, x, z)) out.push([x, z]);
  }
  return out.length ? out : b.ring;
}

class Dem {
  constructor(file, spec) {
    for (const key of ['x0', 'z0', 'cell']) if (!Number.isFinite(spec[key])) throw new InputError('dem needs ' + key);
    const raw = fs.readFileSync(file);
    let at = 0, type = spec.type ?? 'i2', rows = spec.rows, cols = spec.cols;
    if (raw.toString('latin1', 1, 6) === 'NUMPY') {
      const long = raw[6] > 1, size = long ? raw.readUInt32LE(8) : raw.readUInt16LE(8);
      at = (long ? 12 : 10) + size;
      const head = raw.toString('latin1', long ? 12 : 10, at), shape = /'shape': \((\d+), (\d+)\)/.exec(head);
      type = /'descr': '<(f4|i2)'/.exec(head)?.[1];
      if (!type || !shape || /'fortran_order': True/.test(head)) throw new InputError('dem: only two-dimensional <f4 or <i2, row by row');
      rows = +shape[1]; cols = +shape[2];
    }
    const width = type === 'f4' ? 4 : 2, bytes = raw.subarray(at);
    if (!(rows > 1 && cols > 1) || bytes.length !== rows * cols * width) throw new InputError('dem: size does not match rows and cols');
    const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
    Object.assign(this, { x0: spec.x0, z0: spec.z0, cell: spec.cell, scale: spec.scale ?? 1, rows, cols, v: type === 'f4' ? new Float32Array(copy) : new Int16Array(copy) });
  }
  at(x, z) {
    const u = (x - this.x0) / this.cell, v = (z - this.z0) / this.cell;
    if (!(u >= 0 && v >= 0 && u <= this.cols - 1 && v <= this.rows - 1)) return NaN;
    const i = Math.min(Math.floor(u), this.cols - 2), j = Math.min(Math.floor(v), this.rows - 2), a = u - i, b = v - j, k = j * this.cols + i;
    return this.scale * ((this.v[k] * (1 - a) + this.v[k + 1] * a) * (1 - b) + (this.v[k + this.cols] * (1 - a) + this.v[k + this.cols + 1] * a) * b);
  }
  survey() {
    const { low, high, spike } = RULES.ground, out = { cells: this.v.length, bad: 0, spikes: 0, min: Infinity, max: -Infinity };
    for (let k = 0; k < this.v.length; k++) {
      const h = this.v[k] * this.scale;
      if (!(h >= low && h <= high)) { out.bad++; continue; }
      out.min = Math.min(out.min, h); out.max = Math.max(out.max, h);
      if (k % this.cols && Math.abs(h - this.v[k - 1] * this.scale) > spike) out.spikes++;
      if (k >= this.cols && Math.abs(h - this.v[k - this.cols] * this.scale) > spike) out.spikes++;
    }
    return out;
  }
}

async function* features(file) {
  if (/\.(ndjson|geojsonl|geojsons)$/i.test(file)) {
    let n = 0;
    for await (const line of readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity })) {
      n++;
      const text = line.replace(/^\u001e/, '').trim();
      if (!text) continue;
      try { yield JSON.parse(text); } catch { throw new InputError(path.basename(file) + ': line ' + n + ' is not JSON'); }
    }
    return;
  }
  let all;
  try { all = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new InputError(path.basename(file) + ': ' + e.message); }
  if (!Array.isArray(all.features)) throw new InputError(path.basename(file) + ': no features');
  yield* all.features;
}

async function readPolygons(file, project, problems) {
  const out = [];
  let n = 0;
  for await (const f of features(file)) {
    const g = f.geometry, p = f.properties ?? {}, parts = g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : [];
    if (!parts.length) problems.geometry++;
    for (const [outer] of parts) {
      const id = String(f.id ?? p.id ?? n); n++;
      if (!Array.isArray(outer) || outer.length < 4 || outer.some(q => !Number.isFinite(q[0]) || !Number.isFinite(q[1]))) { problems.geometry++; continue; }
      const ring = outer.slice(0, -1).map(q => project(q[0], q[1])), area = areaOf(ring);
      if (area < 1) { problems.geometry++; continue; }
      const x = ring.reduce((s, q) => s + q[0], 0) / ring.length, z = ring.reduce((s, q) => s + q[1], 0) / ring.length;
      out.push({ id, x, z, ring, area, height: number(p.height), levels: number(p.levels ?? p['building:levels']), ground: number(p.ground), shown: true });
    }
  }
  return out;
}

// The building file of the map packs: 'SIMCITY1', cells, then 20 bytes for each building. The mask is 'SIMHIDE1' (1 = hidden).
function readSimCity(file, maskFile, problems) {
  const raw = fs.readFileSync(file);
  if (raw.toString('latin1', 0, 8) !== 'SIMCITY1' || raw.readUInt32LE(12) !== 20) throw new InputError(path.basename(file) + ': not SIMCITY1');
  const cells = raw.readUInt32LE(8), body = 16 + cells * 40, count = (raw.length - body) / 20;
  let mask;
  if (maskFile) {
    mask = fs.readFileSync(maskFile);
    if (mask.toString('latin1', 0, 8) !== 'SIMHIDE1' || mask.readUInt32LE(8) !== count || mask.length !== 16 + count || mask.readUInt32LE(12) !== zlib.crc32(raw)) {
      problems.mask++; mask = undefined;
    }
  }
  const out = [];
  for (let c = 0; c < cells; c++) {
    const h = 16 + c * 40, cx = raw.readDoubleLE(h), cz = raw.readDoubleLE(h + 8), at = Number(raw.readBigUInt64LE(h + 16)), n = raw.readUInt32LE(h + 24), size = raw.readFloatLE(h + 28);
    for (let i = 0; i < n; i++) {
      const o = body + at + i * 20, k = (at / 20) + i, w = raw.readUInt16LE(o + 6) / 100, d = raw.readUInt16LE(o + 8) / 100;
      out.push({ id: String(k), x: cx + raw.readInt16LE(o) / 65534 * size, z: cz + raw.readInt16LE(o + 2) / 65534 * size, area: w * d, ground: raw.readInt16LE(o + 4) / 10,
        box: { w, d, yaw: raw.readUInt16LE(o + 10) / 65536 * 2 * Math.PI }, height: raw.readUInt16LE(o + 12) / 10, levels: NaN, down: raw[o + 14] / 4, shown: !mask || mask[16 + k] === 0 });
    }
  }
  return out;
}

// Order: a believable record, the floors, the neighbours (median of records within 250 m and of a like footprint), the footprint alone.
function fillHeights(list) {
  const R = RULES.height, count = { recorded: 0, floors: 0, neighbours: 0, footprint: 0, outliers: 0 }, grid = new Map(), open = [];
  const cellOf = (x, z) => Math.floor(x / R.near) + ',' + Math.floor(z / R.near);
  const group = a => RULES.fallback.findIndex(([most]) => a < most);
  for (const b of list) {
    const floors = Number.isInteger(b.levels) && b.levels >= 1 && b.levels <= R.maxFloors;
    let good = b.height >= R.min && b.height <= R.max;
    if (good && floors && b.levels >= 3 && !(b.height / b.levels >= R.perFloor[0] && b.height / b.levels <= R.perFloor[1])) good = false;
    if (good && !floors && b.area < R.slimArea && b.height > R.slimHeight) good = false;
    if (Number.isFinite(b.height) && !good) count.outliers++;
    if (good) { b.use = b.height; b.how = 'recorded'; }
    else if (floors) { b.use = R.parapet + R.floor * b.levels; b.how = 'floors'; }
    else { open.push(b); continue; }
    count[b.how]++;
    const key = cellOf(b.x, b.z);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(b);
  }
  for (const b of open) {
    const near = [], i = Math.floor(b.x / R.near), j = Math.floor(b.z / R.near);
    for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) for (const q of grid.get((i + u) + ',' + (j + v)) ?? []) {
      if (group(q.area) === group(b.area) && Math.hypot(q.x - b.x, q.z - b.z) <= R.near) near.push(q.use);
    }
    if (near.length >= R.atLeast) { b.use = Math.min(R.clip[1], Math.max(R.clip[0], median(near))); b.how = 'neighbours'; }
    else { b.use = RULES.fallback[group(b.area)][1]; b.how = 'footprint'; }
    count[b.how]++;
  }
  return count;
}

// Heights in a baked file were decided before; they are only looked at.
function baked(list) {
  const { min, max } = RULES.height;
  for (const b of list) { b.use = b.height; b.how = 'baked'; }
  return { baked: list.length, outliers: list.filter(b => !(b.height >= min && b.height <= max)).length };
}

async function readRoads(file, project, dem, problems) {
  const grid = new Map(), CELL = 50, out = { lines: 0, skipped: 0, ribbon_off_ground: 0 };
  for await (const f of features(file)) {
    const p = f.properties ?? {}, kind = String(p.highway ?? '').replace('_link', '');
    const lines = f.geometry?.type === 'LineString' ? [f.geometry.coordinates] : f.geometry?.type === 'MultiLineString' ? f.geometry.coordinates : [];
    if (!lines.length) { problems.geometry++; continue; }
    // Above or below the ground: bridges have models of their own.
    if ((p.bridge && p.bridge !== 'no') || (p.tunnel && p.tunnel !== 'no') || Number(p.layer ?? 0) !== 0 || ['footway', 'path', 'steps', 'cycleway', 'pedestrian', 'construction', 'proposed', ''].includes(kind)) { out.skipped++; continue; }
    const lanes = number(p.lanes), half = number(p.width) > 0 ? number(p.width) / 2 : kind in ROAD && Number.isInteger(lanes) && lanes > 0 ? lanes * 1.7 + 1 : ROAD[kind] ?? 3.5;
    for (const line of lines) {
      if (line.some(q => !Number.isFinite(q[0]) || !Number.isFinite(q[1]))) { problems.geometry++; continue; }
      const pts = line.map(q => project(q[0], q[1]));
      out.lines++;
      if (dem) line.forEach((q, i) => { if (Number.isFinite(q[2]) && !(Math.abs(q[2] - dem.at(...pts[i])) <= RULES.ground.ribbon)) out.ribbon_off_ground++; });
      for (let i = 1; i < pts.length; i++) {
        const [a, b] = [pts[i - 1], pts[i]], s = { a, b, half }, lo = k => Math.floor((Math.min(a[k], b[k]) - half) / CELL), hi = k => Math.floor((Math.max(a[k], b[k]) + half) / CELL);
        for (let u = lo(0); u <= hi(0); u++) for (let v = lo(1); v <= hi(1); v++) { const key = u + ',' + v; if (!grid.has(key)) grid.set(key, []); grid.get(key).push(s); }
      }
    }
  }
  out.covers = (x, z) => (grid.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) ?? []).some(s => toSegment(x, z, s.a, s.b) < s.half);
  return out;
}

function checkIsolation(manifest, base, fail) {
  const seen = { files: 0, blocked: 0 };
  const name = (text, at) => { const why = blockedBy(text); for (const w of why) fail('isolation', at + ': ' + w); if (why.length) seen.blocked++; return !why.length; };
  for (const s of manifest.sources ?? []) {
    const at = 'source ' + s.id;
    name([s.id, s.path, s.origin, s.url].filter(Boolean).join(' | '), at);
    if (!LICENCES.has(s.licence)) fail('isolation', at + ': licence not on the list: ' + s.licence);
    if (!s.attribution) fail('isolation', at + ': no attribution');
    if (manifest.release === 'public' && s.redistribution !== true) fail('isolation', at + ': redistribution is not confirmed');
  }
  for (const a of manifest.assets ?? []) { seen.files++; name(String(a), 'asset ' + path.basename(String(a))); }
  const walk = (folder, top) => {
    for (const e of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, e.name), rel = path.relative(top, full);
      if (e.isSymbolicLink()) { fail('isolation', 'scan ' + rel + ': links are not followed, put the file itself there'); seen.blocked++; continue; }
      if (!name(rel, 'scan ' + rel)) continue;
      if (e.isDirectory()) { walk(full, top); continue; }
      seen.files++;
      if (/\.json$/i.test(e.name) && fs.statSync(full).size < 4e6 && LINK.test(fs.readFileSync(full, 'utf8'))) { fail('isolation', 'scan ' + rel + ': refers to local photographs'); seen.blocked++; }
    }
  };
  for (const s of manifest.scan ?? []) {
    const top = path.resolve(base, s);
    if (!fs.existsSync(top)) throw new InputError('scan folder not found: ' + s);
    if (name(path.basename(top), 'scan ' + path.basename(top))) walk(top, top);
  }
  return seen;
}

async function check(manifest, base, fillFile) {
  const failures = [], warnings = [], missing = [], fail = (rule, text) => failures.push(rule + ': ' + text);
  if (manifest.schema !== 'seoul-aerial-check/1') throw new InputError('manifest: expected schema seoul-aerial-check/1');
  if (!['local', 'public'].includes(manifest.release)) throw new InputError('manifest: release must be local or public');
  if (!Array.isArray(manifest.origin) || manifest.origin.length !== 2 || !manifest.origin.every(Number.isFinite)) throw new InputError('manifest: origin must be [lon, lat]');
  const report = { event: 'seoul_gis_check', release: manifest.release };
  for (const [key, want] of Object.entries(CONTRACT)) if (manifest.contract?.[key] !== want) fail('contract', key + ' must stay ' + want);
  report.isolation = checkIsolation(manifest, base, fail);
  // A blocked name stops the file from being read at all, also behind a link.
  const open = (file, at) => {
    const full = path.resolve(base, file);
    if (blockedBy(path.relative(base, full)).length || blockedBy(full).length) { fail('isolation', at + ': blocked, not opened'); return; }
    if (!fs.existsSync(full)) throw new InputError(at + ': file not found');
    if (blockedBy(fs.realpathSync(full)).length) { fail('isolation', at + ': leads to a blocked file, not opened'); return; }
    return full;
  };
  const known = new Map((manifest.sources ?? []).map(s => [s.id, s]));
  const credited = (spec, at) => { if (!known.has(spec.source)) fail('isolation', at + ': no entry in sources'); };
  const project = projector(manifest.origin), R = RULES.ground;

  let dem, roads;
  if (manifest.dem) {
    credited(manifest.dem, 'dem');
    const file = open(manifest.dem.path, 'dem');
    if (file) {
      dem = new Dem(file, manifest.dem);
      report.dem = dem.survey();
      if (report.dem.bad) fail('dem', report.dem.bad + ' cells empty or outside ' + R.low + '..' + R.high + ' m');
      if (report.dem.spikes) warnings.push('dem: ' + report.dem.spikes + ' steps over ' + R.spike + ' m between neighbours');
    }
  } else missing.push('dem');
  const roadProblems = { geometry: 0 };
  if (manifest.roads) {
    credited(manifest.roads, 'roads');
    const file = open(manifest.roads.path, 'roads');
    if (file) {
      roads = await readRoads(file, project, dem, roadProblems);
      report.roads = { lines: roads.lines, skipped: roads.skipped, bad_geometry: roadProblems.geometry, ribbon_off_ground: roads.ribbon_off_ground };
      if (!roads.lines) fail('roads', 'no road at ground level');
      if (roadProblems.geometry) fail('roads', roadProblems.geometry + ' without usable geometry');
      if (roads.ribbon_off_ground) fail('dem', roads.ribbon_off_ground + ' road points more than ' + R.ribbon + ' m off the ground');
    }
  } else missing.push('roads');
  if (!manifest.zones?.length) missing.push('zones');
  const zones = (manifest.zones ?? []).map(z => {
    if (!Array.isArray(z.polygon) || z.polygon.length < 3) throw new InputError('zone ' + z.id + ': no polygon');
    return { id: z.id, buffer: z.buffer_m ?? RULES.zoneBuffer, ring: z.polygon.map(p => project(p[0], p[1])) };
  });

  const fill = fillFile ? fs.createWriteStream(fillFile) : undefined;
  report.buildings = [];
  if (!manifest.buildings?.some(b => b.kind === 'surveyed')) missing.push('buildings (surveyed)');
  for (const spec of manifest.buildings ?? []) {
    const at = 'buildings ' + spec.id, problems = { geometry: 0, mask: 0 };
    if (!['surveyed', 'estimated', 'synthetic'].includes(spec.kind)) throw new InputError(at + ': kind must be surveyed, estimated or synthetic');
    credited(spec, at);
    const file = open(spec.path, at), mask = spec.mask && open(spec.mask, at + ' mask');
    if (!file || (spec.mask && !mask)) continue;
    const list = spec.format === 'simcity1' ? readSimCity(file, mask, problems) : await readPolygons(file, project, problems);
    const shown = list.filter(b => b.shown), heights = spec.format === 'simcity1' ? baked(list) : fillHeights(list);
    const r = { id: spec.id, kind: spec.kind, total: list.length, shown: shown.length, hidden: list.length - shown.length, bad_geometry: problems.geometry, heights,
      road_overlap: roads ? 0 : null, floating: dem ? 0 : null, buried: dem ? 0 : null, on_water: dem ? 0 : null, outside_dem: dem ? 0 : null, in_zone: zones.length ? 0 : null, examples: {} };
    const note = (key, b) => { r[key]++; (r.examples[key] ??= []).length < 5 && r.examples[key].push(b.id); };
    for (const b of shown) {
      const pts = roads || dem ? samples(b) : [];
      if (roads && pts.filter(p => roads.covers(...p)).length / pts.length > RULES.road.share) note('road_overlap', b);
      if (dem) {
        const h = pts.map(p => dem.at(...p)), middle = dem.at(b.x, b.z);
        if (!Number.isFinite(middle) || h.some(v => !Number.isFinite(v))) note('outside_dem', b);
        else {
          const base = Number.isFinite(b.ground) ? b.ground : middle, low = Math.min(...h), high = Math.max(...h);
          // Without a depth in the record the wall is taken to reach 2 m below the lowest corner, as the bake does.
          const foot = b.down === undefined ? Math.min(base, base - (middle - low)) - 2 : base - b.down;
          if (middle <= R.water) note('on_water', b);
          if (low < foot - R.seat || base - middle > R.tolerance) note('floating', b);
          else if (high >= base + b.use || middle - base > R.tolerance) note('buried', b);
        }
      }
      if (zones.some(z => toRing(z.ring, b.x, b.z) <= (spec.kind === 'estimated' ? z.buffer : 0))) note('in_zone', b);
    }
    if (fill) for (const b of list) if (b.how !== 'recorded' && b.how !== 'baked') fill.write(JSON.stringify({ layer: spec.id, id: b.id, height: +b.use.toFixed(1), how: b.how }) + '\n');
    if (!list.length) fail(at, 'empty');
    if (heights.baked && heights.outliers) fail(at, heights.outliers + ' baked heights outside ' + RULES.height.min + '..' + RULES.height.max + ' m');
    if (problems.mask) fail(at, 'the mask belongs to another building file');
    if (spec.expect_shown !== undefined && spec.expect_shown !== shown.length) fail(at, 'shown ' + shown.length + ', expected ' + spec.expect_shown);
    for (const key of ['floating', 'buried', 'outside_dem', 'on_water']) if (r[key]) fail('dem', at + ': ' + r[key] + ' ' + key);
    if (r.in_zone && spec.kind !== 'synthetic') fail('zone', at + ': ' + r.in_zone + ' in an airport zone, only the synthetic layer may stand there');
    // Widths of roads are estimates, so a surveyed house is only listed for the mask; a made-up one has to be hidden.
    if (r.road_overlap) spec.kind === 'surveyed' ? warnings.push(at + ': ' + r.road_overlap + ' on a road, put them in the mask') : fail('roads', at + ': ' + r.road_overlap + ' shown on a road');
    if (problems.geometry) warnings.push(at + ': ' + problems.geometry + ' without usable geometry');
    report.buildings.push(r);
  }
  if (fill) await new Promise((done, bad) => fill.on('error', bad).end(done));
  return { ...report, status: failures.length ? 'failed' : missing.length ? 'incomplete' : 'passed', failures, warnings, missing };
}

async function selfTest() {
  // Put together here, so that the public check does not stop this file.
  const PHOTO = 'ngi' + 'i25';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seoul-gis-')), results = [];
  const say = (name, ok, got) => { results.push(ok); console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : ' ' + JSON.stringify(got))); };
  try {
    // A made-up place at 0/0: ground at 10 m, 1 degree is about 111 km.
    const M = 1 / 111319.5, write = (n, v) => fs.writeFileSync(path.join(dir, n), v), N = 101;
    const house = (id, x, y, s, p = {}) => ({ type: 'Feature', id, properties: p, geometry: { type: 'Polygon', coordinates: [[[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]].map(q => q.map(v => v * M))] } });
    const list = (n, f) => write(n, f.map(v => JSON.stringify(v)).join('\n'));
    const dem = new Int16Array(N * N).fill(100);
    write('dem.bin', Buffer.from(dem.buffer));
    const good = [house('a', 100, 100, 12, { height: 9 }), house('b', 130, 100, 12, { height: '12 m' }), house('c', 160, 100, 12, { levels: 3 }), house('gap', 130, 130, 12), house('wild', 160, 130, 12, { height: 900 }), house('ratio', 100, 130, 12, { height: 300, levels: 4 })];
    list('good.ndjson', good);
    list('roads.ndjson', [{ type: 'Feature', properties: { highway: 'primary' }, geometry: { type: 'LineString', coordinates: [[-400 * M, 0], [400 * M, 0]] } },
      { type: 'Feature', properties: { highway: 'primary', bridge: 'yes' }, geometry: { type: 'LineString', coordinates: [[-400 * M, 106 * M], [400 * M, 106 * M]] } }]);
    const source = { id: 'osm', licence: 'ODbL-1.0', attribution: '(c) OpenStreetMap contributors', redistribution: true };
    const base = { schema: 'seoul-aerial-check/1', release: 'public', origin: [0, 0], contract: CONTRACT, sources: [source], dem: { source: 'osm', path: 'dem.bin', rows: N, cols: N, x0: -500, z0: -500, cell: 10, scale: 0.1 },
      roads: { source: 'osm', path: 'roads.ndjson' }, zones: [{ id: 'FIELD', buffer_m: 50, polygon: [[-400, -400], [-300, -400], [-300, -300], [-400, -300]].map(q => q.map(v => v * M)) }],
      buildings: [{ id: 'real', source: 'osm', kind: 'surveyed', path: 'good.ndjson' }] };
    const run = (change, fill) => check({ ...base, ...change }, dir, fill);
    const has = (r, text) => r.status === 'failed' && r.failures.some(f => f.includes(text));
    const other = (name, f, kind = 'estimated') => { list(name, f); return { buildings: [...base.buildings, { id: 'other', source: 'osm', kind, path: name }] }; };

    let r = await run({}, path.join(dir, 'fill.ndjson'));
    say('clean data passes', r.status === 'passed', r);
    const h = r.buildings[0]?.heights;
    say('heights: 2 records, 2 from floors, 2 from neighbours, 2 outliers', h?.recorded === 2 && h.floors === 2 && h.neighbours === 2 && h.outliers === 2, h);
    const filled = fs.readFileSync(path.join(dir, 'fill.ndjson'), 'utf8').trim().split('\n').map(JSON.parse);
    say('a missing height takes the median nearby', filled.find(f => f.id === 'gap')?.height === 10.8, filled);
    r = await run(other('on.ndjson', [house('on', -6, -6, 12, { height: 9 })]));
    say('a made-up house on a road fails', has(r, 'shown on a road') && r.buildings[1].road_overlap === 1, r);
    say('below a bridge is no road', r.buildings[0].road_overlap === 0, r.buildings);
    r = await run(other('on.ndjson', [house('on', -6, -6, 12, { height: 9 })], 'surveyed'));
    say('a surveyed house on a road is only listed', r.status === 'passed' && r.warnings.length === 1, r);
    r = await run(other('dem.ndjson', [house('up', 200, 200, 12, { height: 9, ground: 14 }), house('deep', 230, 200, 12, { height: 9, ground: 0 }), house('far', 5000, 200, 12, { height: 9 })]));
    say('floating, buried and outside are told apart', ['floating', 'buried', 'outside_dem'].every(k => r.buildings[1][k] === 1), r);
    r = await run(other('zone.ndjson', [house('z', -290, -350, 12, { height: 9 })]));
    say('an estimated house beside an airport fails', has(r, 'airport zone'), r);
    r = await run(other('zone.ndjson', [house('z', -290, -350, 12, { height: 9 })], 'surveyed'));
    say('a surveyed house outside the outline passes', r.status === 'passed', r);
    for (const [name, asset] of [['restricted_photo', `incoming/${PHOTO}/x.tif`], ['restricted_photo', 'tiles/37600000_a.png'], ['local_capture', 'Saved_x/HighresScreenshot1.png'], ['paid_asset', 'Content/Megascans/rock.uasset'], ['out_of_scope', 'Meshes/SM_Crosswalk.glb']]) {
      say('blocked: ' + asset, has(await run({ assets: [asset] }), name));
    }
    r = await run({ assets: ['Content/Fabric/awning.png', 'Meshes/SM_Road_W1.glb', 'Meshes/SM_Cargo.glb'] });
    say('like names are not blocked', r.status === 'passed', r.failures);
    fs.mkdirSync(path.join(dir, PHOTO)); fs.copyFileSync(path.join(dir, 'dem.bin'), path.join(dir, PHOTO, 'dem.bin'));
    say('a blocked file is not opened', has(await run({ dem: { ...base.dem, path: PHOTO + '/dem.bin' } }), 'not opened'));
    fs.mkdirSync(path.join(dir, 'pack')); write('pack/manifest.json', JSON.stringify({ ground: 'T_NGII' + '_x' }));
    say('a link inside a pack is found', has(await run({ scan: ['pack'] }), 'refers to local photographs'));
    say('an unknown licence fails', has(await run({ sources: [{ ...source, licence: 'NOASSERTION' }] }), 'licence not on the list'));
    say('another ground height fails', has(await run({ contract: { ...CONTRACT, ground_m: 13 } }), 'ground_m'));
    say('fallback fails', has(await run({ contract: { ...CONTRACT, fallback: true } }), 'fallback'));
    r = await run({ roads: undefined });
    say('a missing layer is not a pass', r.status === 'incomplete' && r.missing[0] === 'roads', r);
    dem[5] = -9999; write('dem.bin', Buffer.from(dem.buffer));
    say('a hole in the heights fails', has(await run({}), 'cells empty'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  console.log(results.filter(Boolean).length + ' of ' + results.length + ' passed');
  return results.every(Boolean) ? 0 : 1;
}

async function main() {
  const args = process.argv.slice(2), value = k => { const i = args.indexOf(k); return i < 0 ? undefined : args[i + 1]; };
  if (args.includes('--self-test')) { process.exitCode = await selfTest(); return; }
  const file = value('--manifest');
  if (!file) throw new InputError('Usage: node scripts/check_seoul_gis.mjs --manifest <corridor.json> [--out <report.json>] [--fill <heights.ndjson>] | --self-test');
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new InputError('manifest: ' + e.message); }
  const report = await check(manifest, path.dirname(path.resolve(file)), value('--fill')), text = JSON.stringify(report, null, 2);
  if (value('--out')) fs.writeFileSync(value('--out'), text + '\n');
  console.log(text);
  process.exitCode = { passed: 0, failed: 1, incomplete: 3 }[report.status];
}

main().catch(e => { console.error('[SeoulGis] ' + (e instanceof InputError ? e.message : e.stack)); process.exitCode = 2; });
