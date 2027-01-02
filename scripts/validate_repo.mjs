#!/usr/bin/env node
// Dependency-free validator for the JSON Schema subset used in this repository.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const fail = (at, why) => errors.push(at + ': ' + why);
const json = file => {
  try { return JSON.parse(fs.readFileSync(path.join(root, file), 'utf8')); }
  catch (err) { fail(file, err.message); return undefined; }
};
const owns = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const supported = new Set('$schema title type const enum properties required additionalProperties items minItems uniqueItems minimum exclusiveMinimum minLength pattern allOf if then else'.split(' '));

function schemaErrors(schema, value, at) {
  const list = [], err = msg => list.push(at + ': ' + msg);
  if (!object(schema)) return [at + ': invalid schema'];
  for (const key of Object.keys(schema)) if (!supported.has(key)) err('unsupported schema keyword ' + key);
  if ('type' in schema) {
    const expected = schema.type;
    const valid = expected === 'object' ? object(value)
      : expected === 'array' ? Array.isArray(value)
      : expected === 'null' ? value === null
      : expected === 'number' ? typeof value === 'number' && Number.isFinite(value)
      : typeof value === expected;
    if (!valid) { err('expected type ' + expected); return list; }
  }
  if ('const' in schema && !equal(value, schema.const)) err('expected constant ' + JSON.stringify(schema.const));
  if (schema.enum && !schema.enum.some(v => equal(value, v))) err('not in allowed values');
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && [...value].length < schema.minLength) err('string too short');
    if (schema.pattern !== undefined && !new RegExp(schema.pattern, 'u').test(value)) err('invalid pattern');
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) err('below minimum');
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) err('below exclusiveMinimum');
  }
  if (object(value)) {
    const props = schema.properties || {};
    if (schema.required) for (const key of schema.required) if (!owns(value, key)) err('missing required field ' + key);
    for (const [key, entry] of Object.entries(value)) {
      if (owns(props, key)) list.push(...schemaErrors(props[key], entry, at + '.' + key));
      else if (schema.additionalProperties === false) err('unexpected field ' + key);
    }
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) err('too few items');
    if (schema.uniqueItems && value.some((v, i) => value.slice(0, i).some(w => equal(v, w)))) err('duplicate items');
    if (schema.items) value.forEach((v, i) => list.push(...schemaErrors(schema.items, v, at + '[' + i + ']')));
  }
  for (const child of schema.allOf || []) list.push(...schemaErrors(child, value, at));
  if (schema.if) {
    const condition = schemaErrors(schema.if, value, at).length === 0;
    const branch = condition ? schema.then : schema.else;
    if (branch) list.push(...schemaErrors(branch, value, at));
  }
  return list;
}

const required = [
  'index.html','packs.json','README.md','LICENSE',
  'starter-kit/index.html','starter-kit/README.md','starter-kit/city_detail_config.sample.json',
  'starter-kit/map_pack_template/manifest.json','starter-kit/aircraft_pack_template/manifest.json',
  'schemas/packs.schema.json','schemas/map_manifest.schema.json','schemas/aircraft_manifest.schema.json',
  'schemas/map_manifest.example.json','schemas/aircraft_manifest.example.json',
  '.github/workflows/validate.yml','.github/workflows/deploy.yml','.github/PULL_REQUEST_TEMPLATE.md',
];
for (const file of required) {
  try { if (!fs.statSync(path.join(root, file)).isFile()) fail(file, 'not a regular file'); }
  catch { fail(file, 'required file missing'); }
}

const schemas = {
  packs: json('schemas/packs.schema.json'),
  map: json('schemas/map_manifest.schema.json'),
  aircraft: json('schemas/aircraft_manifest.schema.json')
};
const catalog = json('packs.json');
if (schemas.packs && catalog !== undefined) errors.push(...schemaErrors(schemas.packs, catalog, 'packs.json'));
for (const legacy of ['map','aircraft']) json('schemas/' + legacy + '_manifest.example.json');

const cityFile = 'starter-kit/city_detail_config.sample.json';
const city = json(cityFile);
const level = v => ['off','low','medium','high'].includes(v);
if (!object(city) || !['low','balanced','high'].includes(city.preset)
    || typeof city.includeLandmarks !== 'boolean' || !object(city.cities)
    || Object.keys(city).sort().join(',') !== 'cities,includeLandmarks,preset') {
  fail(cityFile, 'expected preset / includeLandmarks / cities');
} else {
  for (const [name, cfg] of Object.entries(city.cities)) {
    if (!name.trim() || !object(cfg) || Object.keys(cfg).join(',') !== 'detail' || !level(cfg.detail)) fail(cityFile, 'invalid city detail: ' + name);
  }
}

const mirrorPlaceholder = u => /(^|\.)example\.invalid$/i.test(u.hostname) || u.hostname.endsWith('.invalid') || ['example.com','example.org','example.net'].includes(u.hostname.toLowerCase()) || /REPLACE_WITH|PLACEHOLDER/i.test(u.pathname);
function verifyMirrors(entry, at) {
  for (const raw of Array.isArray(entry.mirrors) ? entry.mirrors : []) {
    let u;
    try { u = new URL(raw); }
    catch { fail(at, 'malformed mirror URL'); continue; }
    if (u.protocol !== 'https:' || u.username || u.password || !u.hostname || u.search || u.hash) {
      fail(at, 'mirrors must be HTTPS links without credentials or query/fragment tokens');
    }
    if (entry.status === 'ready' && mirrorPlaceholder(u)) fail(at, 'ready pack has placeholder mirror');
  }
}
const manifestCache = new Map();
function loadManifest(rel) {
  if (manifestCache.has(rel)) return manifestCache.get(rel);
  if (typeof rel !== 'string' || !/^(starter-kit|manifests)\/[a-z0-9_/-]+\.json$/.test(rel)) {
    fail(String(rel), 'unsafe or unsupported manifest path'); return;
  }
  try {
    const resolved = fs.realpathSync(path.join(root, rel));
    const relative = path.relative(fs.realpathSync(root), resolved);
    if (relative.startsWith('..' + path.sep) || relative === '..' || path.isAbsolute(relative)) {
      fail(rel, 'manifest escapes repository'); return;
    }
  } catch { fail(rel, 'manifest not found'); return; }
  const manifest = json(rel);
  if (!object(manifest)) { fail(rel, 'manifest must be an object'); return; }
  const schema = schemas[manifest.type];
  if (!schema || !['map','aircraft'].includes(manifest.type)) fail(rel, 'unknown manifest type');
  else errors.push(...schemaErrors(schema, manifest, rel));
  verifyMirrors(manifest, rel);
  if (manifest.status === 'ready' && (manifest.license?.spdx === 'NOASSERTION' || !manifest.license?.redistribution_verified)) {
    fail(rel, 'ready requires asserted license and verified redistribution');
  }
  manifestCache.set(rel, manifest);
  return manifest;
}

const listPath = ['starter-kit/map_pack_template/manifest.json','starter-kit/aircraft_pack_template/manifest.json'];
listPath.forEach(loadManifest);

// Check all tracked paths (and nonignored untracked paths) rather than scanning ignored local assets.
let inventory = [];
try {
  inventory = execFileSync('git', ['ls-files','-z','--cached','--others','--exclude-standard'], {
    cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024
  }).split('\0').filter(Boolean);
  const forbidden = /\.(zip|7z|rar|glb|gltf|bin|pak|fbx|blend|uasset|umap|b3dm|i3dm|pnts|cmpt)$/i;
  for (const name of new Set(inventory)) {
    if (forbidden.test(name) || /(^|\/)tileset(?:\.json)?$/i.test(name)) fail(name, 'binary/tileset must be referenced by mirrors or Releases, not committed');
    if (/^(starter-kit|manifests)\/.*\/manifest\.json$/.test(name)) loadManifest(name);
  }
} catch (e) { fail('git', 'cannot inspect indexed files: ' + e.message); }

const ids = new Set();
for (const entry of Array.isArray(catalog?.packs) ? catalog.packs : []) {
  if (!object(entry)) continue;
  const at = 'packs.json (id=' + entry.id + ')';
  if (ids.has(entry.id)) fail(at, 'duplicate id');
  ids.add(entry.id);
  verifyMirrors(entry, at);
  const manifest = loadManifest(entry.manifest);
  if (!manifest) continue;
  if (manifest.type !== entry.type) fail(at, 'manifest type mismatch');
  if (entry.status === 'ready') {
    if (!entry.manifest.startsWith('manifests/')) fail(at, 'ready requires a pack-specific manifest in manifests/');
    for (const key of ['id','type','version','status','sha256','sizeMB','mirrors']) {
      if (!equal(entry[key], manifest[key])) fail(at, 'manifest mismatch: ' + key);
    }
    for (const key of entry.type === 'map' ? ['coverage'] : ['role','hasCockpit']) {
      if (!equal(entry[key], manifest[key])) fail(at, 'manifest mismatch: ' + key);
    }
    if (entry.asset_license === 'NOASSERTION' || entry.asset_license !== manifest.license?.spdx) fail(at, 'ready license mismatch/NOASSERTION');
  }
}

if (errors.length) {
  console.error('FAIL: ' + errors.length + ' validation error(s)');
  for (const error of errors) console.error(' - ' + error);
  process.exitCode = 1;
} else {
  console.log('PASS: catalog (' + catalog.packs.length + ' packs), schemas, ' + manifestCache.size + ' manifest(s), city sample, ' + new Set(inventory).size + ' Git paths');
  console.log('Metadata validation only; release file bytes and compatibility require separate evidence.');
}
