// Сборка index.json и catalog.json из data/tracks.json.
//
// data/tracks.json — единственный файл, который правит человек:
//   { "tracks": [
//       { "id": "12345", "status": "pending_review", "sources": ["legacy", "v2"] },
//       { "id": "12345", "status": "verified", "sources": ["v2"],
//         "title": "Название", "artists": "Артист", "durationMs": 213000,
//         "provenance": { "basis": "artist_permission",
//                         "evidenceUrl": "https://example.com/permission",
//                         "verifiedAt": "2026-01-01" } }
//   ] }
//
// pending_review → только index.json (приложение не играет, в каталоге нет).
// verified       → только catalog.json; рядом обязан лежать tracks/<id>
//                  (или tracks/<id>.mp3) — build проверяет наличие файла.
//
// Правила повторяют валидатор приложения Yunex (projectIndex/projectCatalog
// в inject/vendor/core.js): точные поля, счётчики без ручной правки,
// synthetic ID — /^6000000\d{8}$/, URL проверенного трека строго
// BASE_URL + tracks/<id> (или +.mp3).
//
//   npm run build      — перегенерировать index.json и catalog.json
//   npm run validate   — то же + сверка с файлами на диске (для CI)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = process.argv.includes('--check');

const BASE_URL =
  'https://raw.githubusercontent.com/Yunex-data/Yandex-Music-UnCensored-Data/refs/heads/main/';
const PROJECT = 'Yandex-Music-UnCensored-Data';
const VERSION = '0.1.0'; // поднимать вручную при каждом релизе базы
const MAX_TRACKS = 30000;
const SOURCES = new Map([
  ['legacy', 'https://github.com/Hazzz895/FckCensorData'],
  ['v2', 'https://github.com/fcensor-data/FkCensorData'],
]);
const RIGHTS = new Set([
  'artist_permission',
  'rightsholder_permission',
  'permissive_license',
  'public_domain',
]);

const isSynthetic = (id) => /^6000000\d{8}$/.test(String(id));
const isNumericId = (v) => typeof v === 'string' && /^[0-9]{1,20}$/.test(v) && v === v.trim();
const byId = (a, b) => {
  const x = BigInt(a.id);
  const y = BigInt(b.id);
  return x < y ? -1 : x > y ? 1 : 0;
};

function fail(message) {
  throw new Error(message);
}

function checkSources(sources, id) {
  if (!Array.isArray(sources) || sources.length < 1 || sources.length > SOURCES.size) {
    fail(`${id}: нужен непустой список sources из ${[...SOURCES.keys()].join(', ')}`);
  }
  if (new Set(sources).size !== sources.length || sources.some((s) => !SOURCES.has(s))) {
    fail(`${id}: некорректные sources`);
  }
}

function metadataText(v) {
  return (
    typeof v === 'string' &&
    v.length > 0 &&
    v.length <= 320 &&
    v === v.trim() &&
    !/[\u0000-\u001f\u007f]/.test(v)
  );
}

function evidenceUrl(value) {
  try {
    if (
      typeof value !== 'string' ||
      value.length > 2048 ||
      /[^\x21-\x7e]|\\/.test(value) ||
      /[?#]/.test(value)
    ) {
      return false;
    }
    const authority = /^https:\/\/([^/]+)/i.exec(value)?.[1];
    if (!authority || /[:@]/.test(authority)) return false;
    const u = new URL(value);
    const hostname = u.hostname.replace(/\.$/, '');
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,63}$/.test(hostname) &&
      !/\.(?:local|internal|localhost|test|invalid)$/.test(hostname)
    );
  } catch {
    return false;
  }
}

function verifiedDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || v.startsWith('0000')) return false;
  const d = new Date(v + 'T00:00:00.000Z');
  return (
    Number.isFinite(d.getTime()) &&
    d.toISOString().slice(0, 10) === v &&
    v <= new Date().toISOString().slice(0, 10)
  );
}

const raw = JSON.parse(readFileSync(join(ROOT, 'data', 'tracks.json'), 'utf8'));
if (!raw || !Array.isArray(raw.tracks)) fail('data/tracks.json: ожидается объект с массивом tracks');

const seen = new Set();
const pending = [];
const verified = [];

for (const row of raw.tracks) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) fail('строка трека должна быть объектом');
  if (!isNumericId(row.id)) fail(`некорректный id: ${JSON.stringify(row.id)}`);
  if (seen.has(row.id)) fail(`${row.id}: дубликат`);
  seen.add(row.id);
  checkSources(row.sources, row.id);

  if (row.status === 'pending_review') {
    pending.push({
      id: row.id,
      kind: isSynthetic(row.id) ? 'local_synthetic' : 'yandex_candidate',
      status: 'pending_review',
      sources: [...row.sources],
    });
  } else if (row.status === 'verified') {
    if (!metadataText(row.title)) fail(`${row.id}: нет корректного title`);
    if (!metadataText(row.artists)) fail(`${row.id}: нет корректного artists`);
    if (!Number.isSafeInteger(row.durationMs) || row.durationMs <= 0 || row.durationMs > 86400000) {
      fail(`${row.id}: некорректный durationMs`);
    }
    const p = row.provenance;
    if (!p || typeof p !== 'object') fail(`${row.id}: нет provenance`);
    if (!RIGHTS.has(p.basis)) fail(`${row.id}: неизвестное основание прав: ${p.basis}`);
    if (!evidenceUrl(p.evidenceUrl)) fail(`${row.id}: некорректный evidenceUrl`);
    if (!verifiedDate(p.verifiedAt)) fail(`${row.id}: некорректная дата verifiedAt`);
    // Файл обязан лежать рядом — иначе приложение получит битую ссылку.
    let suffix = '';
    if (existsSync(join(ROOT, 'tracks', row.id))) suffix = '';
    else if (existsSync(join(ROOT, 'tracks', row.id + '.mp3'))) suffix = '.mp3';
    else fail(`${row.id}: нет файла tracks/${row.id} (или .mp3) — загрузите аудио`);
    verified.push({
      id: row.id,
      title: row.title,
      artists: row.artists,
      durationMs: row.durationMs,
      status: 'verified',
      url: BASE_URL + 'tracks/' + row.id + suffix,
      provenance: {
        basis: p.basis,
        evidenceUrl: p.evidenceUrl,
        verifiedAt: p.verifiedAt,
      },
    });
  } else {
    fail(`${row.id}: неизвестный статус ${JSON.stringify(row.status)}`);
  }
}

if (pending.length > MAX_TRACKS) fail(`pending_review больше лимита ${MAX_TRACKS}`);

pending.sort(byId);
verified.sort(byId);

// Счётчики индекса полностью вычисляются из строк — руками их не править.
const actual = new Map([...SOURCES.keys()].map((k) => [k, 0]));
let overlap = 0;
let local = 0;
for (const t of pending) {
  if (t.sources.length > 1) overlap++;
  if (t.kind === 'local_synthetic') local++;
  for (const s of t.sources) actual.set(s, actual.get(s) + 1);
}
for (const [key] of SOURCES) {
  if (actual.get(key) === 0) {
    fail(`нет ни одного pending_review из источника ${key}: валидатор приложения требует оба источника`);
  }
}

const index = {
  project: PROJECT,
  schemaVersion: 1,
  version: VERSION,
  counts: {
    unique: pending.length,
    overlap,
    local_synthetic: local,
    yandex_candidates: pending.length - local,
    unverified: pending.length,
  },
  sources: [...SOURCES.entries()].map(([key, repository]) => ({
    key,
    repository,
    count: actual.get(key),
  })),
  tracks: pending,
};

const catalog = {
  schemaVersion: 1,
  version: VERSION,
  count: verified.length,
  tracks: verified,
};

const indexText = JSON.stringify(index, null, 2) + '\n';
const catalogText = JSON.stringify(catalog, null, 2) + '\n';

if (CHECK) {
  for (const [name, expected] of [
    ['index.json', indexText],
    ['catalog.json', catalogText],
  ]) {
    let current = null;
    try {
      current = readFileSync(join(ROOT, name), 'utf8');
    } catch {
      /* файла нет */
    }
    if (current !== expected) {
      fail(`${name} не совпадает с data/tracks.json — выполните npm run build и закоммитьте результат`);
    }
  }
  console.log(
    `validate ok: pending ${pending.length} (overlap ${overlap}, synthetic ${local}), verified ${verified.length}`
  );
} else {
  writeFileSync(join(ROOT, 'index.json'), indexText);
  writeFileSync(join(ROOT, 'catalog.json'), catalogText);
  console.log(
    `index.json и catalog.json обновлены: pending ${pending.length} (overlap ${overlap}, synthetic ${local}), verified ${verified.length}`
  );
}
