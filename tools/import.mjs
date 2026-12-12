// Импорт кандидатов из существующих баз legacy и v2.
//
// Источники:
//   legacy — Hazzz895/FckCensorData, list.json: { "tracks": { "<id>": "<url>" | {"url": …} } }
//   v2     — fcensor-data/FkCensorData, list_v2.json: sources[].tracks — карта
//            метаданных по исходным ID Яндекс Музыки.
//
// Результат — data/tracks.json: пересечение попадает первым (sources:
// ["legacy","v2"]), дальше только-legacy и только-v2. Существующие строки
// (verified с метаданными и провенансом) сохраняются как есть, у pending
// обновляются только sources. Запуск: npm run import
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const LEGACY_URL =
  'https://raw.githubusercontent.com/Hazzz895/FckCensorData/refs/heads/main/list.json';
const V2_URL = 'https://raw.githubusercontent.com/fcensor-data/FkCensorData/refs/heads/main/list_v2.json';
const MAX_TRACKS = 30000;
const isId = (v) => typeof v === 'string' && /^[0-9]{1,20}$/.test(v);
const byId = (a, b) => (BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0);

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

function legacyIds(value) {
  const ids = new Set();
  const tracks = value?.tracks;
  if (tracks && typeof tracks === 'object' && !Array.isArray(tracks)) {
    for (const k of Object.keys(tracks)) if (isId(k)) ids.add(k);
  }
  return ids;
}

function v2Ids(value) {
  const ids = new Set();
  const sources = Array.isArray(value?.sources) ? value.sources : [];
  for (const src of sources) {
    const tracks = src?.tracks && typeof src.tracks === 'object' ? src.tracks : {};
    for (const k of Object.keys(tracks)) if (isId(k)) ids.add(k);
  }
  return ids;
}

const [legacy, v2] = await Promise.all([fetchJson(LEGACY_URL).then(legacyIds), fetchJson(V2_URL).then(v2Ids)]);
console.log(`legacy: ${legacy.size} ID, v2: ${v2.size} ID`);

const overlap = [...legacy].filter((id) => v2.has(id)).sort(byId);
const onlyLegacy = [...legacy].filter((id) => !v2.has(id)).sort(byId);
const onlyV2 = [...v2].filter((id) => !legacy.has(id)).sort(byId);
console.log(`пересечение: ${overlap.length}, только legacy: ${onlyLegacy.length}, только v2: ${onlyV2.length}`);

const path = join(ROOT, 'data', 'tracks.json');
const existing = new Map();
if (existsSync(path)) {
  const data = JSON.parse(readFileSync(path, 'utf8'));
  for (const row of data.tracks || []) if (row && isId(row.id)) existing.set(row.id, row);
}

const rows = [];
const used = new Set();
// Существующие verified не трогаем вообще.
for (const row of existing.values()) {
  if (row.status === 'verified') {
    rows.push(row);
    used.add(row.id);
  }
}
// Кандидаты: сначала пересечение (надёжнее всего), потом остальные.
const ordered = [
  ...overlap.map((id) => ({ id, sources: ['legacy', 'v2'] })),
  ...onlyLegacy.map((id) => ({ id, sources: ['legacy'] })),
  ...onlyV2.map((id) => ({ id, sources: ['v2'] })),
];
for (const cand of ordered) {
  if (rows.length >= MAX_TRACKS) break;
  if (used.has(cand.id)) continue;
  const prev = existing.get(cand.id);
  rows.push(
    prev && prev.status === 'pending_review'
      ? { ...prev, sources: cand.sources }
      : { id: cand.id, status: 'pending_review', sources: cand.sources }
  );
  used.add(cand.id);
}

rows.sort((a, b) => byId(a.id, b.id));
writeFileSync(path, JSON.stringify({ tracks: rows }, null, 2) + '\n');
const pendingCount = rows.filter((r) => r.status === 'pending_review').length;
const verifiedCount = rows.length - pendingCount;
console.log(`data/tracks.json: ${rows.length} строк (pending_review ${pendingCount}, verified ${verifiedCount})`);
if (rows.length >= MAX_TRACKS) console.log('ВНИМАНИЕ: достигнут лимит приложения — хвост кандидатов отброшен');
