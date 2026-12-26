const test = require('node:test');
const assert = require('node:assert/strict');
const { FarmClient } = require('../src/client');

test('天下号搜索结果解析出加好友链接和昵称', () => {
  const html = '<a href="http://tx.com.cn/space/index.do?uid=30146530">﹏谨此而已〞</a>'
    + '<a href="/relate/friendAugment.do?z=abc&amp;friendId=30146530&amp;cfId=12">加好友</a>';
  assert.deepEqual(FarmClient.parseFriendSearch(html), {
    found: true,
    uid: '30146530',
    name: '﹏谨此而已〞',
    href: '/relate/friendAugment.do?z=abc&friendId=30146530&cfId=12',
  });
});

test('加好友结果区分发送成功和已经是好友', () => {
  const sent = FarmClient.parseAddFriendResult('<div>操作成功 加好友请求已发送成功,等待对方同意.</div>');
  const already = FarmClient.parseAddFriendResult('<div>操作错误 哎呀 好友(30146530) 还未处理您的好友请求,暂不能重复申请加好友,请稍后再试.</div>');
  assert.equal(sent.ok, true);
  assert.equal(sent.already, false);
  assert.match(sent.message, /已发送成功/);
  assert.equal(already.ok, true);
  assert.equal(already.already, true);
  assert.match(already.message, /暂不能重复申请/);
});
const { PastureClient, PetClient, GoldClient } = require('../src/plugins');

test('农场任务、种子袋和仓库解析支持z参数在业务参数前', async () => {
  const client = new FarmClient('');
  client.req = async (path) => {
    if (path === 'taskOrders.do') return '<a href="orderInfo.do?z=t&amp;taskId=42">日常任务</a>';
    if (path.startsWith('myBag.do')) return '水晶兰(12粒)<a href="sowSeedsAll.do?z=t&amp;seedsId=104">种植</a>';
    if (path.startsWith('myStore.do')) return '水晶兰(8)<a href="lock.do?z=t&amp;seedsId=104&amp;lock=0&amp;pn=1">锁</a>总价:960';
    throw new Error(path);
  };
  assert.deepEqual(await client.getTasks(), [{ taskId: 42, name: '日常任务' }]);
  assert.deepEqual(await client.getBag(), [{ name: '水晶兰', count: 12, seedsId: 104 }]);
  assert.deepEqual(await client.getStore(), { totalValue: 960, items: [{ name: '水晶兰', count: 8, seedsId: 104, locked: true }] });
});

test('我的土地翻页链接z参数在pn前面时仍读取全部页', async () => {
  const client = new FarmClient('');
  const page = (pos, landId, next) => `我的农场<strong>黑土地${pos}\n</strong>:(空地)<a href="upLandInfo.do?z=t&amp;landId=${landId}">1星</a>`
    + (next ? `<a href="myLand.do?z=t&amp;pn=${next}">&gt;&gt;下页</a>` : '');
  client.req = async (path) => {
    if (path === 'index.do') return '金币:1 等级:1 ' + page(1, 11, 2);
    const pn = +(path.match(/^myLand\.do\?pn=(\d+)$/) || [])[1];
    if (!pn) throw new Error(path);
    return pn === 2 ? page(2, 22, 3) : page(3, 33); // 越界页被夹到最后一页
  };
  const farm = await client.getFarm(5);
  assert.deepEqual(farm.lands.map((l) => [l.pos, l.landId, l.empty]), [[1, 11, true], [2, 22, true], [3, 33, true]]);
});

test('推荐种植和商店种子目录解析支持动态z参数', async () => {
  const client = new FarmClient('');
  client.req = async (path) => {
    if (path === 'myInfo.do') return '推荐种植:<a href="seedsInfo.do?z=t&amp;seedsId=104">等级种子</a>';
    if (path === 'seedsInfo.do?seedsId=104') return '种子详细介绍 水晶兰 种子价格:100金币 果实售价:200金币 所需等级:1级';
    if (path.startsWith('shop.do')) return '水晶兰:1级 单价:100金币<a href="seedsInfo.do?z=t&amp;seedsId=104">[购买]</a>';
    throw new Error(path);
  };
  assert.equal((await client.getRecommendedSeed()).seedsId, 104);
  assert.deepEqual(FarmClient.parseShopItems(await client.req('shop.do?category=0&lv=0&pn=1')), [{ name: '水晶兰', level: 1, price: 100, seedsId: 104 }]);
});

test('魔种商店翻页解析 paySeedsId，并和金币种子一起进目录', async () => {
  const html = '<img alt="百子莲" />百子莲<br/>单价:1200哇币<a href="paySeedsInfo.do?z=t&amp;paySeedsId=10047&amp;open=1">[购买]</a>51条,1/2页';
  assert.deepEqual(FarmClient.parsePaySeeds(html), [{ name: '百子莲', level: 0, price: 1200, seedsId: 10047, pay: true }]);
  assert.equal(FarmClient.pageCount(html), 2);

  const client = new FarmClient('');
  const seen = [];
  client.req = async (path) => {
    seen.push(path);
    if (path.startsWith('shop.do?category=0')) return '26条,1/1页 水晶兰:1级 单价:100金币<a href="seedsInfo.do?z=t&amp;seedsId=104">[购买]</a>';
    if (path.startsWith('shop.do?category=1')) return '兰花:5级 单价:3000金币<a href="seedsInfo.do?z=t&amp;seedsId=55">[购买]</a>';
    if (path === 'paySeeds.do?pn=1') return html + '<a href="paySeeds.do?pn=2">下页</a>';
    if (path === 'paySeeds.do?pn=2') return '风信子<br/>单价:1400哇币<a href="paySeedsInfo.do?paySeedsId=10048">[购买]</a>51条,2/2页';
    throw new Error(path);
  };
  const catalog = await client.getSeedCatalog();
  assert.deepEqual(catalog.map((s) => [s.seedsId, s.gift, s.pay]), [[104, false, false], [55, true, false], [10047, false, true], [10048, false, true]]);
  assert.equal(seen.filter((p) => p.startsWith('shop.do?category=0')).length, 6);
  assert.ok(seen.includes('paySeeds.do?pn=2'));
});

test('种子目录缓存为空时从已保存文件找回种子', () => {
  const os = require('node:os');
  const path = require('node:path');
  const fs = require('node:fs');
  const catalog = require('../src/seed-catalog');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'txbot-catalog-'));
  const file = path.join(dir, 'seed-catalog.json');
  const original = catalog.FILE;
  fs.writeFileSync(file, JSON.stringify({ seeds: [{ seedsId: 10030, name: '美女樱', pay: true }], updatedAt: 1 }));
  catalog._setFileForTest(file);
  try {
    assert.equal(catalog.find(10030).name, '美女樱');
  } finally {
    catalog._setFileForTest(original);
    catalog.load();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('牧场和圣衣链接解析支持动态z参数', async () => {
  const pasture = new PastureClient('');
  pasture.req = async () => '<strong>雌舍1:大象(收获期)</strong><a href="harvest.do?z=t&amp;id=7">收获</a><a href="myFemales.do?z=t&amp;id=8">补栏</a><a href="feedConfirm.do?z=t&amp;id=9&amp;uid=1">喂食</a><a href="clean.do?z=t&amp;id=9&amp;from=1">洗澡</a>';
  const info = await pasture.getInfo();
  assert.deepEqual(info.harvestable, [7]);
  assert.deepEqual(info.idleCorrals, [8]);
  assert.equal(info.needFeed, 1);

  const gold = new GoldClient('');
  gold.req = async () => '新手试练场(0级)<a href="areaDig.do?z=t&amp;id=3">进入</a>';
  assert.deepEqual(await gold.getAreaList(), [{ name: '新手试练场', level: 0, mapId: 3 }]);
});

test('牧场幼仔库存可解析oneKeyFeedAnimal链接并用于补栏', async () => {
  const pasture = new PastureClient('');
  const requests = [];
  pasture.req = async (path) => {
    requests.push(path);
    if (path.startsWith('myFemales.do')) return '母鸡(10)<a href="oneKeyFeedAnimal.do?z=t&amp;femaleid=1&amp;">[饲养]</a><br/>大象(2)<a href="oneKeyFeedAnimal.do?z=t&amp;femaleid=6&amp;">[饲养]</a>';
    if (path === 'index.do') return '<a href="myFemales.do?z=t&amp;id=8">补栏</a>';
    return '饲养成功';
  };
  assert.deepEqual(await pasture.getBabies(), [{ name: '母鸡', count: 10, femaleid: 1 }, { name: '大象', count: 2, femaleid: 6 }]);
  const result = await pasture.restockAll();
  assert.deepEqual(result, { n: 1, name: '母鸡' });
  assert.deepEqual(requests, ['myFemales.do?oneKey=oneKey', 'index.do', 'myFemales.do?oneKey=oneKey', 'feed.do?femaleid=1&fcorralid=8&pn=0']);
});

test('宠物劳动收获链接支持动态z参数', async () => {
  const pet = new PetClient('');
  pet.req = async () => '<a href="harvest.do?z=t&amp;tpi=0&amp;ht=1&amp;gid=2&amp;pp=3">收获</a>';
  let called = null;
  const originalReq = pet.req;
  pet.req = async (path) => { if (path.startsWith('harvest.do')) called = path; return originalReq(path); };
  assert.equal(await pet.harvestWork(), 1);
  assert.equal(called, 'harvest.do?z=t&tpi=0&ht=1&gid=2&pp=3');
});

test('好友土地和留言链接支持动态z参数', async () => {
  const client = new FarmClient('');
  client.req = async (path) => {
    if (path === 'friendLand.do') return '<a href="harvestFriendLand.do?z=t&amp;landId=11">收割</a><a href="waterFriendLand.do?z=t&amp;landId=12&amp;tuid=99">浇水</a><a href="killFriendInsects.do?z=t&amp;landId=13">杀虫</a>';
    if (path.includes('commonReceiveManage')) return '<a href="/im/cs/commonReceiveDetail.do?z=t&amp;id=71">留言</a>';
    throw new Error(path);
  };
  assert.deepEqual(await client.getFriendLandTasks(), [
    { landId: '11', canHarvest: true, needDig: false, needKill: false, needWeed: false, needWater: false, tuid: null },
    { landId: '13', canHarvest: false, needDig: false, needKill: true, needWeed: false, needWater: false, tuid: null },
    { landId: '12', canHarvest: false, needDig: false, needKill: false, needWeed: false, needWater: true, tuid: '99' },
  ]);
  assert.deepEqual(await client.getMessagePage(), [71]);
});

test('圣衣只解析普通敌人，按敌人等级过滤并排除带★的Boss', async () => {
  const gold = new GoldClient('');
  const areaHtml = `
    金刚傀儡(27级)<form action="fightingEnemy.do?z=t" method="post"><input type="hidden" name="mapId" value="21"><input type="hidden" name="enemyId" value="19"></form>
    铁甲骑士(30级)<form action="fightingEnemy.do?z=t" method="post"><input type="hidden" name="mapId" value="21"><input type="hidden" name="enemyId" value="21"></form>
    ★恶魔圣者(25级)<form action="fightingBoss.do?z=t" method="post"><input type="hidden" name="mapId" value="21"><input type="hidden" name="bossId" value="30"></form>
  `;
  gold.req = async () => areaHtml;
  const all = await gold.getAreaBosses(21);
  assert.deepEqual(all.map(({ name, level, enemyId, targetType }) => ({ name, level, enemyId, targetType })), [
    { name: '金刚傀儡', level: 27, enemyId: 19, targetType: 'enemy' },
    { name: '铁甲骑士', level: 30, enemyId: 21, targetType: 'enemy' },
  ]);
  gold.getAreaList = async () => [{ name: '神圣堡垒', level: 24, mapId: 21 }];
  const targets = await gold.getFightStatus(29);
  assert.deepEqual(targets.map(({ name, level, enemyId }) => ({ name, level, enemyId })), [{ name: '金刚傀儡', level: 27, enemyId: 19 }]);
  const capped = await gold.getFightStatus(35);
  assert.deepEqual(capped.map(({ name, level, enemyId }) => ({ name, level, enemyId })), [{ name: '金刚傀儡', level: 27, enemyId: 19 }]);
});

test('圣衣从真实链接文本读取敌人名称，不会与前一个目标错位', async () => {
  const gold = new GoldClient('');
  gold.req = async () => '<a href="fightingBoss.do?mapId=3&bossId=1">★首领(10级)</a><br/><a href="fightingEnemy.do?mapId=3&enemyId=11&z=t">幼狼(2级)</a><br/><a href="fightingEnemy.do?mapId=3&enemyId=10&z=t">地底鼠人(3级)</a>';
  assert.deepEqual((await gold.getAreaBosses(3)).map(({ name, level, enemyId }) => ({ name, level, enemyId })), [
    { name: '幼狼', level: 2, enemyId: 11 },
    { name: '地底鼠人', level: 3, enemyId: 10 },
  ]);
});

test('圣衣普通敌人使用fightingEnemy接口', async () => {
  const gold = new GoldClient('');
  const requests = [];
  gold.req = async (path, options) => {
    requests.push({ path, options });
    if (requests.length === 1) return '<wml><postfield name="fightEnemyId" value="351164535" /></wml>';
    return '战斗胜利 获得经验';
  };
  const result = await gold.fightEnemy(21, 19, 'fightingEnemy.do?mapId=21&enemyId=19&z=t');
  assert.equal(result.ok, true);
  assert.deepEqual(requests, [
    { path: 'fightingEnemy.do?mapId=21&enemyId=19&z=t', options: undefined },
    { path: 'fightingEnemy.do?z=', options: { method: 'POST', body: 'fightEnemyId=351164535&fightMethod=2' } },
  ]);
});

test('圣衣地图页POST表单入口会提交mapId和enemyId', async () => {
  const gold = new GoldClient('');
  const requests = [];
  gold.req = async (path, options) => {
    requests.push({ path, options });
    if (requests.length === 1) {
      return '<form action="fightingEnemy.do?z=t" method="post"><input type="hidden" name="fightEnemyId" value="351208971"/><input type="hidden" name="fightMethod" value="2"/></form>';
    }
    return '战斗胜利 获得经验';
  };
  const result = await gold.fightEnemy(3, 11, 'fightingEnemy.do?z=t');
  assert.equal(result.ok, true);
  assert.deepEqual(requests, [
    { path: 'fightingEnemy.do?z=t', options: { method: 'POST', body: 'mapId=3&enemyId=11' } },
    { path: 'fightingEnemy.do?z=t', options: { method: 'POST', body: 'fightEnemyId=351208971&fightMethod=2' } },
  ]);
});

test('圣衣打怪未提交参数时识别操作有误', async () => {
  const gold = new GoldClient('');
  gold.req = async () => '战斗 操作有误! >>返回黄金圣衣';
  const result = await gold.fightEnemy(3, 11, 'fightingEnemy.do?z=t');
  assert.equal(result.ok, false);
  assert.equal(result.reason, '操作有误(未提交战斗参数)');
});

test('圣衣打怪识别杀死怪物的真实结算文案', async () => {
  const gold = new GoldClient('');
  gold.req = async () => '战斗 你杀死了幼狼 【获得】 怪物印记 X1 经验:1 铜币:13 返回上一页';
  const result = await gold.fightEnemy(3, 11, 'fightingEnemy.do?z=t');
  assert.equal(result.ok, true);
  assert.equal(result.reason, '战斗胜利');
});
