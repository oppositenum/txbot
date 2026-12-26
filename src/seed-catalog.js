// 全局种子目录：随便挑一个能登录的号，每小时翻完金币商店 + 魔种商店。
// 所有账号的「种植种子」下拉共用这一份，不再按账号现场抓。
const fs = require('fs');
const path = require('path');
const { baseDir } = require('./paths');
const { FarmClient } = require('./client');
const store = require('./store');

let filePath = path.join(baseDir, 'data', 'seed-catalog.json');
const INTERVAL_MS = 60 * 60 * 1000;

let cache = { seeds: [], updatedAt: null, sourceId: null, error: null };
let timer = null;
let refreshing = null;

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (Array.isArray(raw.seeds)) cache = { seeds: raw.seeds, updatedAt: raw.updatedAt || null, sourceId: raw.sourceId || null, error: raw.error || null };
  } catch (e) {
    if (e.code !== 'ENOENT') console.error('读取种子目录失败:', e.message);
  }
}

function save() {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify({ seeds: cache.seeds, updatedAt: cache.updatedAt, sourceId: cache.sourceId, error: cache.error }, null, 2));
}

function snapshot() {
  return {
    seeds: cache.seeds,
    updatedAt: cache.updatedAt,
    count: cache.seeds.length,
    sourceId: cache.sourceId,
    error: cache.error,
    refreshing: !!refreshing,
  };
}

function readSeeds() {
  if (!cache.seeds.length) load();
  return cache.seeds;
}

function find(seedsId) {
  return readSeeds().find((s) => s.seedsId === +seedsId) || null;
}

function pickAccount() {
  const accounts = store.list().filter((a) => a.cookie || (a.useruid && a.password));
  return accounts.find((a) => a.id === cache.sourceId && !a.status?.needLogin)
    || accounts.find((a) => !a.status?.needLogin)
    || accounts[0]
    || null;
}

async function clientFor(acc, relogin) {
  if (acc.cookie && !acc.status?.needLogin) return new FarmClient(acc.cookie, { proxy: acc.proxy });
  if (acc.useruid && acc.password && relogin) {
    if (await relogin(acc.id)) {
      const fresh = store.get(acc.id);
      return new FarmClient(fresh.cookie, { proxy: fresh.proxy });
    }
  }
  if (acc.cookie) return new FarmClient(acc.cookie, { proxy: acc.proxy });
  throw new Error('没有可用的登录态');
}

async function refresh(relogin) {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const acc = pickAccount();
    if (!acc) throw new Error('没有可用账号，无法抓取种子目录');
    const c = await clientFor(acc, relogin);
    const seeds = await c.getSeedCatalog();
    if (!seeds.length) throw new Error('抓到的种子目录是空的');
    cache = { seeds, updatedAt: Date.now(), sourceId: acc.id, error: null };
    save();
    const label = acc.name || acc.useruid || acc.id;
    console.log(`[种子目录] 已用 ${label} 更新 ${seeds.length} 种`);
    return snapshot();
  })().catch((e) => {
    cache.error = e.message;
    save();
    console.error('[种子目录] 更新失败:', e.message);
    throw e;
  }).finally(() => { refreshing = null; });
  return refreshing;
}

function start(relogin) {
  load();
  if (timer) return;
  const due = !cache.updatedAt || Date.now() - cache.updatedAt >= INTERVAL_MS;
  const kick = () => refresh(relogin).catch(() => {});
  if (due) setTimeout(kick, 8000);
  timer = setInterval(kick, INTERVAL_MS);
}

module.exports = {
  get FILE() { return filePath; },
  INTERVAL_MS, load, snapshot, find, refresh, start,
  _setFileForTest(next) { filePath = next; cache = { seeds: [], updatedAt: null, sourceId: null, error: null }; },
};
