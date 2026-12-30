// 엑자일 빌드노트 · 시세 모으기 (팬이 만든 비공식 도구)
// poe.ninja와 poe2scout의 공개 경제 API를 한 번에 하나씩 천천히 읽어 prices.json 하나로 모아요.
// 앱은 이 파일만 받아요. 로그인·쿠키·게임 접속은 쓰지 않아요.
import fs from 'node:fs';
const N = process.env.NINJA || 'https://poe.ninja', S = process.env.SCOUT || 'https://api.poe2scout.com', GAP = +(process.env.GAP ?? 2500), OUT = process.env.OUT || 'prices.json';
const UA = 'ExileBuildNote-prices/1.0 (fan app; contact: https://github.com/dejavu0917-commits/exile-build-note/issues)';
const EX = ['Currency', 'Fragments', 'Abyss', 'UncutGems', 'LineageSupportGems', 'Essences', 'SoulCores', 'Idols', 'Runes', 'Ritual', 'Expedition', 'Delirium', 'Breach', 'Verisium', 'Forgemarks'];
const UQ = ['UniqueWeapons', 'UniqueArmours', 'UniqueAccessories', 'UniqueFlasks', 'UniqueCharms', 'UniqueJewels', 'UniqueSanctumRelics', 'UniqueTablets'];
const wait = (n) => new Promise((r) => setTimeout(r, n)), num = (v) => { v = v === null || v === '' ? NaN : Number(v); return Number.isFinite(v) && v > 0 ? +v.toPrecision(5) : 0; }, txt = (v) => (typeof v === 'string' && v.trim() && v.length <= 100 ? v.trim() : ''), now = () => new Date().toISOString();
let last = 0; const down = new Set(), errs = [];
/* 요청은 한 번에 하나. 막히거나(403·429) 두 번 연달아 실패하면 그 사이트는 이번 회차에 더 부르지 않아요 */
const bad = {};
async function get(host, p) {
  if (down.has(host)) throw new Error('이번 회차 중단'); await wait(Math.max(0, last + GAP - Date.now())); last = Date.now();
  try { const r = await fetch(host + p, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(30000) }); if ([401, 403, 429].includes(r.status)) down.add(host); if (!r.ok) throw new Error('HTTP ' + r.status); const j = await r.json(); bad[host] = 0; return j; }
  catch (e) { if ((bad[host] = (bad[host] || 0) + 1) >= 2) down.add(host); errs.push(`${p.split('?')[0]} ${(p.match(/(?:type|category)=[\w-]+/) || [''])[0]} ${e.message}`); throw e; }
}
let old = { leagues: [] }; try { const o = JSON.parse(fs.readFileSync(OUT, 'utf8')); if (o.schema === 1 && Array.isArray(o.leagues)) old = o; } catch {}
const out = { schema: 1, at: now(), note: 'Reference prices from poe.ninja and poe2scout. Not affiliated with Grinding Gear Games.', leagues: [] }; let fresh = 0;
const list = await get(N, '/poe2/api/economy/leagues').catch(() => null);
const ids = Array.isArray(list) && list.length ? list.map((x) => txt(x && x.id)).filter(Boolean) : [], main = ids[0], use = main ? [main, 'HC ' + main].filter((x) => ids.includes(x)) : old.leagues.map((l) => l.id);
const sl = await get(S, '/poe2/Leagues').catch(() => null);
for (const id of use) {
  const was = old.leagues.find((l) => l.id === id) || {}, L = { id, rate: was.rate || null, nin: { ...(was.nin || {}) }, sc: was.sc || null }, q = encodeURIComponent(id);
  for (const t of EX) try {
    const j = await get(N, `/poe2/api/economy/exchange/current/overview?league=${q}&type=${t}`); if (!j.core || j.core.primary !== 'divine' || !Array.isArray(j.lines)) throw new Error('모양이 달라요: ' + t);
    if (t === 'Currency') L.rate = { ex: num((j.core.rates || {}).exalted), ch: num((j.core.rates || {}).chaos), at: now() };
    const nm = new Map((j.items || []).map((x) => [x.id, txt(x.name)])); L.nin[t] = { at: now(), l: j.lines.map((x) => [nm.get(x.id) || '', num(x.primaryValue), num(x.volumePrimaryValue)]).filter((x) => x[0] && x[1]) }; fresh++;
  } catch (e) { if (/모양/.test(e.message)) errs.push(e.message); }
  for (const t of UQ) try {
    const j = await get(N, `/poe2/api/economy/stash/current/item/overview?league=${q}&type=${t}`); if (!j.core || j.core.primary !== 'divine' || !Array.isArray(j.lines)) throw new Error('모양이 달라요: ' + t);
    L.nin[t] = { at: now(), l: j.lines.map((x) => [txt(x.name), txt(x.baseType), x.corrupted ? 1 : 0, num(x.primaryValue), Math.round(num(x.listingCount)), txt(x.variant)]).filter((x) => x[0] && x[1] && x[3]) }; fresh++;
  } catch (e) { if (/모양/.test(e.message)) errs.push(e.message); }
  /* 두 번째 출처. 가격 단위는 엑잘티드이고, 1디바인이 몇 엑잘티드인지는 리그 정보에 있어요 */
  const m = Array.isArray(sl) && sl.find((x) => x && x.Value === id), div = m ? num(m.DivinePrice) : 0;
  if (div) try {
    const c = await get(S, `/poe2/Leagues/${q}/Items/Categories`), sc = { at: now(), div, cur: [], uq: [] };
    for (const [k, kind, key] of [['Currencies', 'cur', 'CurrencyCategories'], ['Uniques', 'uq', 'UniqueCategories']]) for (const g of (c[key] || []).map((x) => txt(x.ApiId)).filter(Boolean)) for (let p = 1, n = 1; p <= n && p <= 6; p++) {
      const j = await get(S, `/poe2/Leagues/${q}/${k}/ByCategory?category=${encodeURIComponent(g)}&page=${p}&perPage=200`); n = +j.Pages || 1;
      for (const x of j.Items || []) { const v = num(x.CurrentPrice), nq = Math.round(num(x.CurrentQuantity)); if (!v) continue; if (kind === 'cur' && txt(x.Text)) sc.cur.push([txt(x.Text), v, nq]); if (kind === 'uq' && txt(x.Name) && txt(x.Type)) sc.uq.push([txt(x.Name), txt(x.Type), v, nq]); }
    }
    L.sc = sc; fresh++;
  } catch (e) {}
  out.leagues.push(L);
}
if (errs.length) console.log('못 받은 것:\n' + errs.join('\n'));
if (!fresh || !out.leagues.length) { console.log('새로 받은 시세가 없어서 파일을 바꾸지 않아요.'); process.exit(1); }
fs.writeFileSync(OUT, JSON.stringify(out)); console.log(`리그 ${out.leagues.length}개, 새로 받은 묶음 ${fresh}개`); for (const l of out.leagues) console.log(l.id, l.rate, Object.entries(l.nin).map(([k, v]) => `${k} ${v.l.length}`).join(', '), l.sc ? `scout ${l.sc.cur.length}+${l.sc.uq.length} (1div=${l.sc.div}ex)` : 'scout 없음');
