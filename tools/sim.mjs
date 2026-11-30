// 잿빛 심연 헤드리스 시뮬레이터
// 사용법: node tools/sim.mjs [게임 분] [시드 수]
// index.html의 게임 코드를 DOM 없이 불러와 step()을 직접 돌린다.
// 세 경우를 비교한다: 장비 없음 / 장비 착용(세트 끔) / 세트 착용(세트 켬, 세트를 모아 입는 정책)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(here, '..', 'index.html'), 'utf8');
let code = html.match(/<script>([\s\S]*?)<\/script>/)[1];
if (process.env.NOEV) code = code.replace('const EV_ON=1,', 'const EV_ON=0,');
// 성장 곡선 실험용: WM=1.8 IG=1.085 WD=1 로 바꿔 돌려 볼 수 있음
for (const [env, name] of [['WM', 'WALL_M'], ['IG', 'ITEM_G'], ['WD', 'WALL_D'], ['WDR', 'WALL_DR'], ['WDM', 'WALL_DMIN']]) if (process.env[env]) code = code.replace(/const WALL_M=[^;]*;/, l => l.replace(new RegExp('\\b' + name + '=[0-9.]+'), name + '=' + process.env[env]));

const MINUTES = +(process.argv[2] || 30);
const SEEDS = +(process.argv[3] || 3);
const MANAGE = +(process.env.MANAGE || 10); // 몇 초(게임 시간)마다 장비를 정리하는지

// 아무 속성이나 받아 주는 가짜 DOM
function stub() {
  const f = function () {};
  return new Proxy(f, {
    get(t, k) {
      if (k === Symbol.toPrimitive) return () => 0;
      if (k === 'then') return undefined;
      if (!(k in t) || k === 'length' || k === 'name') t[k] = stub();
      return t[k];
    },
    apply() { return stub(); },
    set(t, k, v) { t[k] = v; return true; },
  });
}
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const EXPORTS = ['RT','step','calc','recalc','genItem','upgradeScore','setCounts','SETS','SET_RATE','SLOTS','TALENTS','SKILLS','xpNeed','slotCount','sc','stageName','salvVal','enhCost','BR_LV','SKMAP','GEMS','GEMMAP','gemOk','sockCount','gemAutoMerge','gemUsedBy','LEG','skCost','monS','itemS','bossStat','mkLegItem'];
function boot(seed) {
  Math.random = mulberry32(seed);
  const doc = stub();
  const win = stub();
  const ls = { getItem: () => null, setItem() {}, removeItem() {} };
  const fn = new Function('document', 'window', 'setInterval', 'setTimeout', 'requestAnimationFrame', 'localStorage', 'navigator',
    code + `
;const __o={get S(){return S}};
for(const k of ${JSON.stringify(EXPORTS)})try{__o[k]=eval(k);}catch(e){}
return __o;`);
  return fn(doc, win, () => 0, () => 0, () => 0, ls, stub());
}

const TAL_ORDER = ['str', 'vit', 'pre', 'cru', 'agi', 'arm', 'foc', 'hun', 'rec', 'luc', 'gre'];

function manage(G, mode) {
  const S = G.S, RT = G.RT;
  // 특성: 우선순위대로, 앞 항목을 조금씩 번갈아 찍음
  let left = process.env.NOTAL ? 0 : S.lvl - 1 - Object.values(S.tal).reduce((a, b) => a + b, 0);
  while (left > 0) {
    const T = TAL_ORDER.map(id => G.TALENTS.find(t => t.id === id)).filter(t => (S.tal[t.id] || 0) < t.max)
      .sort((a, b) => (S.tal[a.id] || 0) - (S.tal[b.id] || 0))[0];
    if (!T) break;
    S.tal[T.id] = (S.tal[T.id] || 0) + 1; left--;
  }
  // 스킬 장착: 배운 스킬 중 늦게 열리는 것부터 (보조 스킬은 피의 서약만 마지막 칸에), 갈래는 열리면 차례대로 고름 (v0.5)
  if (G.BR_LV) {
    const learned = G.SKILLS.filter(sk => S.skills[sk.id]);
    const atk = learned.filter(sk => !sk.sup).sort((a, b) => b.lv - a.lv).map(sk => sk.id);
    const n = G.slotCount(); const pickS = atk.slice(0, n - (S.skills.blood && n >= 4 ? 1 : 0));
    if (S.skills.blood && n >= 4) pickS.push('blood');
    S.slots = Array.from({ length: S.slots.length }, (_, i) => pickS[i] || null);
    for (const sk of learned) { if (!sk.br) continue; const ch = S.br[sk.id] || (S.br[sk.id] = []);
      sk.br.forEach((t, i) => { if (S.skills[sk.id] >= G.BR_LV[i] && !ch[i]) ch[i] = t[(sk.id.length + i) % t.length].id; }); }
  }
  // 보조 젬 (v0.5.1): 같은 젬 3개는 합치고, 장착 스킬마다 맞는 젬을 우선순위대로 끼움
  if (G.GEMS && S.gems) {
    G.gemAutoMerge(); S.sock = {};
    const order = ['split','focus','widen','chaing','haste','fireconv','coldconv','linger','leechg','boom','shockg'];
    const pool = S.gems.slice().sort((a, b) => b.r - a.r || order.indexOf(a.g) - order.indexOf(b.g));
    for (const id of S.slots) { if (!id) continue; const sk = G.SKMAP[id], n = G.sockCount(S.skills[id] || 1), got = [];
      for (const x of pool) { if (got.length >= n) break; if (G.gemUsedBy(x.u) || got.some(u => S.gems.find(z => z.u === u).g === x.g)) continue;
        if (G.gemOk(G.GEMMAP[x.g], sk)) { got.push(x.u); S.sock[id] = got; } } }
  }
  // 스킬 레벨업: 장착 스킬 중 가장 싼 것
  for (let k = 0; k < (process.env.NOTAL ? 0 : 20); k++) {
    const ids = S.slots.slice(0, G.slotCount()).filter(Boolean);
    const c = id => G.skCost ? G.skCost(id) : Math.ceil(40 * Math.pow(1.45, S.skills[id] - 1));
    const id = ids.sort((a, b) => c(a) - c(b))[0];
    if (!id || S.gold < c(id) * 1.2 || S.skills[id] >= 30) break;
    S.gold -= c(id); S.skills[id]++;
  }
  if (mode === 'none') { for (const it of S.inv) S.stones += G.salvVal(it); S.inv = []; G.recalc(); return; }
  // 한 부위씩 더 좋은 것으로 교체
  for (let pass = 0; pass < 7; pass++) {
    let best = null, bs = 1.01;
    for (const it of S.inv) { const sc = G.upgradeScore(it); if (sc > bs) { bs = sc; best = it; } }
    if (!best) break;
    S.inv.splice(S.inv.indexOf(best), 1); const old = S.eq[best.slot]; S.eq[best.slot] = best; if (old) S.inv.push(old); G.recalc();
  }
  // 스킬 전용 전설 (v0.6): 장착 스킬의 전용 전설이 가방에 있으면 그 부위에 입힘 (그 부위가 이미 스킬 전설이면 그대로)
  if (G.LEG && !process.env.NOLEG) for (const it of S.inv.slice()) { const L = it.leg && G.LEG[it.leg]; if (!L || !L.sk || !S.slots.includes(L.sk)) continue;
    const cur = S.eq[it.slot]; if (cur && cur.leg && G.LEG[cur.leg] && G.LEG[cur.leg].sk && S.slots.includes(G.LEG[cur.leg].sk)) continue;
    S.inv.splice(S.inv.indexOf(it), 1); if (cur) S.inv.push(cur); S.eq[it.slot] = it; G.recalc(); }
  // 세트 정책: 가진 세트 조각을 묶어서 입었을 때 더 강하면 통째로 교체
  if (mode === 'set') {
    const score = eq => { const c = G.calc(eq); return c.power * (1 + c.bossDmg / 300) * Math.sqrt(c.ehp); };
    for (const id in G.SETS) {
      const eq = Object.assign({}, S.eq);
      for (const part of G.SETS[id].parts) {
        const cand = S.inv.filter(x => x.set === id && x.slot === part).sort((a, b) => b.ilvl - a.ilvl)[0];
        if (cand) eq[part] = cand;
      }
      if (score(eq) > score(S.eq) * 1.01) {
        for (const part in eq) if (eq[part] !== S.eq[part]) {
          S.inv.splice(S.inv.indexOf(eq[part]), 1); if (S.eq[part]) S.inv.push(S.eq[part]); S.eq[part] = eq[part];
        }
        G.recalc();
      }
    }
  }
  // 정리: 세트 조각과 전설은 남기고 나머지 분해
  S.inv = S.inv.filter(it => {
    if ((mode === 'set' && it.set) || it.rarity === 3) return true;
    S.stones += G.salvVal(it); return false;
  }).slice(-40);
  // 강화: 장착 장비 중 가장 싼 강화
  for (let k = 0; k < (process.env.NOENH ? 0 : 10); k++) {
    const list = Object.values(S.eq).filter(it => it && (it.enh || 0) < 10).sort((a, b) => G.enhCost(a).st - G.enhCost(b).st);
    const it = list[0]; if (!it) break; const c = G.enhCost(it);
    if (S.stones < c.st || S.gold < c.g) break;
    S.stones -= c.st; S.gold -= c.g; it.enh = (it.enh || 0) + 1; G.recalc();
  }
}

// 지금 장비로 30초 안에 잡을 수 있는 가장 높은 보스 스테이지 (관문 포함)
function headroom(G) {
  const S = G.S, RT = G.RT, keep = JSON.stringify({ stage: S.stage, kills: S.kills, gold: S.gold, xp: S.xp, lvl: S.lvl, stones: S.stones, inv: S.inv.length, stats: S.stats });
  const save = { stage: S.stage, kills: S.kills, gold: S.gold, xp: S.xp, lvl: S.lvl, stones: S.stones, inv: S.inv.slice(), gems: S.gems.slice(), stats: Object.assign({}, S.stats), max: S.maxStage, auto: S.autoPush };
  const R0 = Math.random;
  const ok = st => { let w = 0; for (let k = 0; k < 2; k++) { S.stage = st; S.maxStage = st; S.autoPush = false; G.recalc();
      RT.enemies = []; RT.boss = true; RT.wantBoss = false; RT.cds = {}; RT.hero.hp = RT.cs.hp; RT.hero.dead = 0; RT.spawnT = 0; RT.pend = []; RT.clones = [];
      const b0 = S.stats.bosses, d0 = S.stats.deaths;
      for (let t = 0; t < 34 && S.stats.bosses === b0 && S.stats.deaths === d0 && RT.boss; t += 0.05) G.step(0.05);
      if (S.stats.bosses > b0) w++; } return w >= 1; };
  let lo = save.max, hi = save.max; if (!ok(lo)) { lo = save.max - 1; hi = lo; } else { while (hi < save.max + 400 && ok(hi + 10)) hi += 10; lo = hi; hi = hi + 10; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ok(m)) lo = m; else hi = m; } }
  Object.assign(S, { stage: save.stage, kills: save.kills, gold: save.gold, xp: save.xp, lvl: save.lvl, stones: save.stones, inv: save.inv, gems: save.gems, stats: save.stats, maxStage: save.max, autoPush: save.auto });
  RT.boss = false; RT.enemies = []; G.recalc(); return lo;
}
function run(mode, seed) {
  const G = boot(seed);
  if (mode === 'gear' && G.SET_RATE) { G.SET_RATE.kill = 0; G.SET_RATE.boss = 0; }
  const T = MINUTES * 60, dt = 0.05; let t = 0, nextM = 0;
  const marks = {}, gates = {}, probes = [], probeAt = [5, 10, 20, 30];
  while (t < T) {
    G.step(dt); t += dt;
    if (t >= nextM) { manage(G, mode); nextM += MANAGE; }
    for (const m of [10, 30, 60, 120]) if (!marks[m] && t >= m * 60) marks[m] = G.S.maxStage;
    if (process.env.PROBE && probeAt.length && t >= probeAt[0] * 60) { probes.push(probeAt.shift() + '분 ' + G.S.maxStage + '/' + headroom(G)); }
    const ms = G.S.maxStage; if (ms > 10 && (ms - 1) % 10 === 0 && gates[ms - 1] === undefined) gates[ms - 1] = t / 60;
  }
  const S = G.S, C = G.RT.cs;
  return { G, ev: S.ev ? JSON.stringify(Object.fromEntries(Object.entries(S.ev).map(([k, v]) => [k, v.won + '/' + v.met]))) : '', gems: S.stats.gems || 0, gates, probes, gateBest: S.gate ? Math.round(S.gate.best * 100) : null, maxStage: S.maxStage, lvl: S.lvl, marks, deaths: S.stats.deaths, sets: S.stats.sets, legends: S.stats.legends,
    eqSets: G.setCounts ? G.setCounts(S.eq) : {}, dps: C.dps, ehp: C.ehp };
}

const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
const out = {};
const MODES = (process.env.MODES || 'none,gear,set').split(',');
for (const mode of MODES) {
  const rs = []; for (let i = 0; i < SEEDS; i++) rs.push(run(mode, 1000 + i * 7919));
  out[mode] = rs;
  const ms = Object.keys(rs[0].marks).map(m => `${m}분 ${avg(rs.map(r => r.marks[m])).toFixed(1)}`).join(' · ');
  console.log(`[${{ none: '장비 없음', gear: '장비 착용(세트 끔)', set: '세트 착용' }[mode]}] 최고 스테이지 ${rs.map(r => r.maxStage).join('/')} (평균 ${avg(rs.map(r => r.maxStage)).toFixed(1)}) · ${ms} · Lv ${avg(rs.map(r => r.lvl)).toFixed(1)} · 사망 ${avg(rs.map(r => r.deaths)).toFixed(1)}`);
  console.log(`   전설 ${avg(rs.map(r => r.legends)).toFixed(1)} · 세트 ${avg(rs.map(r => r.sets)).toFixed(1)} · 젬 ${avg(rs.map(r => r.gems)).toFixed(1)} · 이벤트(성공/만남) ${rs.map(r => r.ev).join(' ')}`);
  if (process.env.PROBE) console.log(`   보스 여유(최고/잡을 수 있는 보스): ${rs.map(r => r.probes.join(' ')).join(' | ')}`);
  console.log(`   관문 돌파(분) [마지막 관문 돌파율 ${rs.map(r => r.gateBest + '%').join('/')}]: ${rs.map(r => Object.entries(r.gates).map(([g, m]) => g + '→' + m.toFixed(1)).join(' ')).join(' | ')}`);
  if (mode === 'set') for (const r of rs) console.log(`   세트 드롭 ${r.sets}개, 착용 세트 ${JSON.stringify(r.eqSets)}`);
}

if (G0ok()) {
// 같은 아이템 레벨의 세트 한 벌로 갈아입으면 얼마나 바뀌는지 (장비 착용 결과 기준)
console.log('\n[세트 효과 크기] 장비 착용 경우의 최종 장비에서, 같은 부위를 같은 레벨의 희귀 장비로 채웠을 때 대비 세트로 채웠을 때');
const base = out.gear[0];
console.log(`  기준: 스테이지 ${base.G.S.maxStage}, 아이템 레벨 ${base.G.S.maxStage}의 세트/희귀 조각을 각 41번 뽑아 중앙값 (나머지 부위는 그대로)`);
const G = base.G; const S = G.S; const ilvl = S.maxStage;
for (const id in G.SETS) {
  const SD = G.SETS[id];
  for (const n of [2, 4]) {
    const P = [], B = [], E = [];
    for (let smp = 0; smp < 41; smp++) {
      const eq = Object.assign({}, S.eq), eqR = Object.assign({}, S.eq);
      for (const part of SD.parts.slice(0, n)) {
        let it; for (let k = 0; k < 500; k++) { it = G.genItem(ilvl, 4, id); if (it.slot === part) break; }
        let rr; for (let k = 0; k < 500; k++) { rr = G.genItem(ilvl, 2); if (rr.slot === part) break; }
        it.enh = rr.enh = eq[part] ? eq[part].enh || 0 : 0; eq[part] = it; eqR[part] = rr;
      }
      const c0 = G.calc(eqR), c1 = G.calc(eq);
      P.push(c1.power / c0.power); B.push(c1.power * (1 + c1.bossDmg / 100) / (c0.power * (1 + c0.bossDmg / 100))); E.push(c1.ehp / c0.ehp);
    }
    const med = a => a.sort((x, y) => x - y)[a.length >> 1];
    const pct = r => ((med(r) - 1) * 100).toFixed(0).padStart(4) + '%';
    console.log(`  ${SD.n} ${n}세트: 화력 ${pct(P)} · 보스 화력 ${pct(B)} · 생존력 ${pct(E)}`);
  }
}
}
function G0ok() { return out.gear && out.gear[0].G.SETS; }

// 전투 측정: 정적 수치에 안 잡히는 효과(흡혈·처치 회복·화염 폭발·반사 등)를 보려고,
// 장비 착용 경우의 최종 장비로 최고 스테이지에서 3분 사냥(보스 없음)을 돌려 처치 수·사망을 잰다.
if (G0ok()) {
  const G = out.gear[0].G, S = G.S, RT = G.RT; let st = S.maxStage;
  const keep = { lvl: S.lvl, xp: S.xp, gold: S.gold, stage: S.stage, auto: S.autoPush, eq: S.eq };
  const fight = (eq, sec = 180) => {
    S.eq = eq; S.stage = st; S.autoPush = false; S.kills = 0; G.recalc();
    RT.enemies = []; RT.boss = false; RT.wantBoss = false; RT.cds = {}; RT.hero.hp = RT.cs.hp; RT.hero.dead = 0; RT.spawnT = 0.3;
    const k0 = S.stats.kills, d0 = S.stats.deaths;
    for (let t = 0; t < sec; t += 0.05) { G.step(0.05); S.kills = 0; }
    const r = { k: S.stats.kills - k0, d: S.stats.deaths - d0 };
    Object.assign(S, { lvl: keep.lvl, xp: keep.xp, gold: keep.gold });
    return r;
  };
  // 기준 장비가 버거워하는 스테이지(1분에 60마리 미만이거나 사망)를 찾아 그곳에서 잰다
  const N = 7;
  // id: 세트 이름, parts: 바꿀 부위, asSet: false면 같은 부위를 희귀로
  const mkEq = (id, n, asSet = true) => {
    const eq = Object.assign({}, keep.eq);
    for (const part of (id ? G.SETS[id].parts : ['weapon', 'chest', 'gloves', 'boots']).slice(0, n)) {
      let it; for (let k = 0; k < 500; k++) { it = id && asSet ? G.genItem(st, 4, id) : G.genItem(st, 2); if (it.slot === part) break; }
      it.enh = eq[part] ? eq[part].enh || 0 : 0; eq[part] = it;
    }
    return eq;
  };
  for (let tries = 0; tries < 60; tries++) { const r = fight(mkEq(null, 4), 60); if (r.k < 60 || r.d > 0) break; st += 2; }
  const avgFight = (id, asSet) => { let k = 0, d = 0; for (let i = 0; i < N; i++) { const r = fight(mkEq(id, 4, asSet)); k += r.k; d += r.d; } return { k: k / N, d: d / N }; };
  console.log(`\n[전투 측정] 기준 장비가 버거워지는 스테이지 ${st}(최고 기록 ${S.maxStage})에서 3분 사냥, 같은 레벨 조각 4개로 갈아입고 ${N}번 평균 (보스 제외)`);
  for (const id in G.SETS) {
    const b = avgFight(id, false), r = avgFight(id, true);
    console.log(`  ${G.SETS[id].n} 4세트: 처치 ${r.k.toFixed(1)} vs 같은 부위 희귀 ${b.k.toFixed(1)} (${((r.k / b.k - 1) * 100).toFixed(0)}%) · 사망 ${r.d.toFixed(1)} vs ${b.d.toFixed(1)}`);
  }
  S.eq = keep.eq; S.stage = keep.stage; S.autoPush = keep.auto; G.recalc();
}

// 관문 측정 (v0.7): 벽은 지역 끝 관문 보스라서, 같은 레벨 조각 4개로 갈아입고 다음 관문 보스를 제한 시간 동안 때려 깎은 비율을 잰다.
if (G0ok() && out.gear[0].G.bossStat) {
  const G = out.gear[0].G, S = G.S, RT = G.RT; let gate = Math.ceil(S.maxStage / 10) * 10; const keep = { eq: S.eq, stage: S.stage, max: S.maxStage, auto: S.autoPush, lvl: S.lvl, xp: S.xp, gold: S.gold };
  const N = +(process.env.GATEN || 15); let il = Math.min(gate, S.maxStage + 1);
  const mkEq = (id, asSet) => { const eq = Object.assign({}, keep.eq);
    for (const part of (id ? G.SETS[id].parts : ['weapon', 'chest', 'gloves', 'boots']).slice(0, 4)) {
      let it; for (let k = 0; k < 500; k++) { it = id && asSet ? G.genItem(il, 4, id) : G.genItem(il, 2); if (it.slot === part) break; }
      it.enh = eq[part] ? eq[part].enh || 0 : 0; eq[part] = it; }
    return eq; };
  const fightGate = eq => { S.eq = eq; S.stage = gate; S.maxStage = gate; S.autoPush = false; G.recalc();
    RT.enemies = []; RT.boss = true; RT.wantBoss = false; RT.cds = {}; RT.pend = []; RT.clones = []; RT.hero.hp = RT.cs.hp; RT.hero.dead = 0; RT.spawnT = 0;
    const b0 = S.stats.bosses, d0 = S.stats.deaths, lim = 30 + RT.cs.bossTime; let f = 0, t = 0;
    for (; t < 45; t += 0.05) { G.step(0.05); const e = RT.enemies.find(x => x.boss); if (e) f = Math.max(f, 1 - e.hp / e.max);
      if (S.stats.bosses > b0) { f = lim / Math.max(1, t); break; } if (!RT.boss || S.stats.deaths > d0) break; }
    Object.assign(S, { lvl: keep.lvl, xp: keep.xp, gold: keep.gold }); return f; };
  const avgF = (id, asSet) => { let s = 0; for (let i = 0; i < N; i++) s += fightGate(mkEq(id, asSet)); return s / N; };
  console.log(`\n[관문 측정] 관문 ${gate}(최고 기록 ${keep.max}) 보스를 제한 시간 동안 때려 깎은 비율(잡으면 제한 시간÷걸린 시간, 100% 넘음), 아이템 레벨 ${il} 조각 4개, ${N}번 평균`);
  let base = avgF(null, false);
  console.log(`  관문 ${gate}, 아이템 레벨 ${il} — 희귀 4개(기준): ${(base * 100).toFixed(0)}%`);
  for (const id in G.SETS) { const b = avgF(id, false), r = avgF(id, true); console.log(`  ${G.SETS[id].n} 4세트: ${(r * 100).toFixed(0)}% vs 같은 부위 희귀 ${(b * 100).toFixed(0)}% (×${(r / b).toFixed(2)})`); }
  // 장착 스킬의 전용 전설 하나를 같은 부위 희귀 대신 입었을 때
  for (const sk of S.slots.filter(Boolean)) { const lid = Object.keys(G.LEG).find(k => G.LEG[k].sk === sk && !G.LEG[k].br); if (!lid) continue;
    let a = 0, b = 0; for (let i = 0; i < N; i++) { const L = G.mkLegItem(lid, il); let R; for (let k = 0; k < 500; k++) { R = G.genItem(il, 2); if (R.slot === L.slot) break; }
      const e1 = Object.assign({}, keep.eq, { [L.slot]: L }), e0 = Object.assign({}, keep.eq, { [L.slot]: R }); a += fightGate(e1); b += fightGate(e0); }
    console.log(`  전설 ${G.LEG[lid].n}(${G.SKMAP[sk].n}): ${(a / N * 100).toFixed(0)}% vs 같은 부위 희귀 ${(b / N * 100).toFixed(0)}% (×${(a / b).toFixed(2)})`); }
  S.eq = keep.eq; S.stage = keep.stage; S.maxStage = keep.max; S.autoPush = keep.auto; RT.boss = false; RT.enemies = []; G.recalc();
}
