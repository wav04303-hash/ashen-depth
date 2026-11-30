# 잿빛 심연 — 작업 안내

작업을 시작할 때는 이 파일과 `CHANGELOG.md` 맨 위 항목만 읽으면 현재 상태를 알 수 있다.

## 현재 상태
- 최신 버전과 변경 내역: `CHANGELOG.md` (최신이 위)
- 플레이 주소: https://wav04303-hash.github.io/ashen-depth/
- 장르: 디아블로·토치라이트형 아이템 파밍 RPG, 자동 전투 + 빌드 짜기
- 핵심 루프: 자동 사냥 → 장비 드롭 → 비교·장착 → 분해 → 마력석으로 강화/재련 → 보스 돌파 → 다음 지역
- 다음 후보: 균열형 엔드게임(v1.0), 고대 등급, 원소 피해 체계, 균열형 엔드게임, 장비 필터, 보관함, 업적, 정예 몬스터

## 코드 구조
- 게임 전체가 `index.html` 한 파일이다. 앱 설치용으로 `manifest.webmanifest`, `sw.js`(오프라인 캐시), 아이콘 PNG(`tools/make-icons.py`로 생성)가 옆에 있다(v0.4.3).
- 상태는 `S`(`newState()`가 기본값, `applySave()`가 병합), 실행 중 값은 `RT`다.
- 능력치 계산은 `calc()`, 반영은 `recalc()`. 전투 한 틱은 `step(dt)`(0.05초 단위).
- 수치 기준(v0.7 성장 곡선): `sc(st)=1.1^(st-1)`, 지역 번호 `tierOf(st)=floor((st-1)/10)`(지역 반복해도 계속 셈).
  - 몬스터 생명력 `30×monS(st)`, `monS=sc×WALL_M^tier`. 공격력은 `3×itemS(st)`(장비 성장을 따라감 → 벽은 화력 벽). 보스 `bossStat(st)`: 생명력 320×, 공격력 6.6×itemS, **관문**(`isGate`: 10·20·30…)은 생명력만 `WALL_M`배.
  - 아이템 `itemS(il)=ITEM_G^(il-1)×ITEM_JUMP[tier]`, `ITEM_JUMP[t]`(지역 t에서 t+1로 넘어갈 때 `WALL_M×(1.1/ITEM_G)^10/DRIFT(t)`를 곱해 둔 표) → 지역 하나 통틀어 장비가 몬스터보다 `DRIFT(t)=WALL_DMIN+(WALL_D−WALL_DMIN)×WALL_DR^t`배 덜 자람(v0.8: 앞은 가파르고 깊을수록 완만, 바닥 있음). 지금 `WALL_M=8, ITEM_G=1.085, WALL_D=2.6, WALL_DR=0.7, WALL_DMIN=1.35`. 일반 처치 드롭은 지역 끝을 넘지 않음(`regionEnd`), 보스 드롭은 st+2(관문 보스면 다음 지역 장비).
  - 골드·강화·재련 비용은 `itemS`, 경험치는 `sc`. 스킬 강화 `skCost(id)=15×1.35^(L-1)×itemS(maxStage)`. 방어 피해 감소 = 방어도/(방어도+40×itemS(st)), 최대 80%.
  - 관문 기록 `S.gate={st,best,tries}`(`gateLive()`·`gateFail()`), 화면 `#gatebar`. 옛 저장(`gate` 없음)은 `applySave()`에서 같은 세기의 새 스테이지·아이템 레벨로 옮김.
- 영웅 기본치: 생명력 80+레벨×4, 공격력 5+레벨×0.5 (v0.2).
- 등급(`rarity`): 0 일반, 1 마법, 2 희귀, 3 전설, 4 세트(v0.3). 비용 계산은 `rk(it)`로 세트를 2.5등급으로 친다.
- 지역(v0.8, 10곳): `REGIONS`(이름·배경·`feat`)·`BOSSES`·`PART`(입자)·`MON`(도트, 지역 순서대로)·`SET_BY_REGION`이 모두 같은 순서. 새 지역을 붙일 땐 다섯 표에 한 줄씩. 1~6 기존, 7 피의 성채(`regen` 적 재생 2%/보스 0.5%), 8 수정 동굴(`shield` 생명력 30% 보호막 `e.sh`, 스킬 1.5배, 화상 무시), 9 폐허 왕국(`horde` +1마리·85%), 10 별이 떨어진 사막(`swift` 공격 1.5배·85%). 설명 `FEAT`. `stageName()`의 Ⅱ·Ⅲ은 `REGIONS.length×10`마다.
- 세트(v0.4 6종 + v0.8 4종): guard 파수꾼(평원·생존), rot 썩은 뿌리(숲·흡혈), blade 칼날(묘지·치명타), magma 용암 심장(용암·광역), frost 서리 망령(첨탑·스킬), hunter 사냥꾼(공허·보스), ember 핏빛 잉걸(성채·화상: `ignite`·`burnMul`·`burnAmp`), prism 수정 공명(수정·기절: `stunCh`·`stunT`·`stunAmp`), legion 망국 기사단(폐허·소환: `knights`·`knightMul`·`knightCast`, `knightStrike()`), star 별똥별(사막·유성: `meteor`·`meteorMul`, `meteorFall()`). 발동형 효과는 `calc()`가 `c.power`에 어림으로 더함(▲·자동 장착·시뮬용). `SETS`(부위·2/4세트 효과), `SET_BY_REGION`(지역마다 하나), `SET_COL`(오라·도감 색), `SET_RATE`(희귀→세트 전환 확률). 드롭은 `rollDrop()`, 세트 효과는 `calc()`에서 `setCounts()`로 적용. 확률·발동형 효과(`dmgTaken`, `reflect`, `critHeal`, `cdReset`, `bossTime`, `bossReset`, v0.4의 `leechMult`(생명력 흡수에 곱), `killHeal`(`kill()`), `blast`(평타 뒤 화염 폭발 확률))는 `calc()` 결과에 실려 `step()`에서 쓰인다.

- 특수 이벤트(v0.9): `EVENTS`(goblin·elite·chest·siege: 이름·색·제한 시간), `EV_ON`·`EV_RATE`(무리마다 2.5%)·`EV_GAP`(40초). `spawnPack()`이 이벤트를 열고(`startEvent()`), 진행 중이면 `evSpawn()`이 대신 적을 냄. 시간·도망·재생은 `evTick(dt)`(`step()`), 끝은 `evEnd(win)`(보상). 적 표시는 `e.ev`·`e.gob`(고블린, `gobSprite`)·`e.elite`(접사 `ELITE_AFX`). 상자 그림 `chestSprite()`. 실행 중 `RT.ev={k,t,max,wave,kills,…}`, 기록 `S.ev[k]={met,won}`(`evRecHTML()`). 보상 장비 레벨은 `evIlvl()`(지역 끝을 넘지 않음). `kill()` 안에서 이벤트를 끝낼 땐 `setTimeout0()`(다음 틱 `RT.later`).
- 편의(v0.4): `S.autoEquip`/`tryAutoEquip()`(5% 넘게 강하면 장착), `S.setSeen`/`markSeen()`(세트 도감), `RT.invF`(가방 필터: all·up·set·부위), `countUp()`→`RT.upCount`(장비 탭 ▲ 개수).
- 정리 규칙(v0.4.2): `S.sort={on,weak,weakTo,dup,legDup,keep[],gemMerge}`(`sortDefault()`), 판정은 `salvReason(it,{pickup,fresh})`(우선순위: 잠금 > `keep` 옵션 > 도감 새 조각 > dup·legdup(`legRival()`, 같은 `it.leg` 더 높은 ilvl)·weak > 등급별 `S.autoSalv`), 가방 정리는 `sortSweep()`, 30초 주기와 기록 묶음은 `sortTick()`(`step()`에서 호출, `RT.sortT`·`RT.sortAgg`). 테스트: `node tools/tests/sort-rules.mjs`. 가방 필터 `RT.invF`에 `leg`(v0.6.1). 스킬 탭은 `RT.skV`(eq·all·gem)와 `RT.skOpen`(펼친 스킬 하나, v0.6.1). 

- 그래픽(v0.4.1, 도트): `draw()`가 저해상도 캔버스 `LO`(화면/`PX`=3)에 그리고 키워 붙인다. 스프라이트는 문자열 격자(`HERO_BODY`, `SWORD`, `MON[]`, `DECO`)를 `bake()`로 한 번 구워 `SPRC`에 캐시(테두리·명암 자동). 영웅 동작은 `HERO_POSES`, 적은 `monSprite(지역, 보스, 프레임, 흰색, 공격)`. 이펙트는 `RT.fx`의 `k`로 `FXR[k]`가 그리며, 스킬은 `SKILLS[].fx={t,col}` + `skFx()`. 배경은 `bgCache`·`floorCache`·`vigCache`(지역·크기마다 한 번), `MOBILE`이면 입자 60%.

- 스킬(v0.5): `SKILLS[]`는 `{id,n,lv,cd,tags[],fx,p:{수치},d(P),br:[[갈래…]…],sup?,lvl?}`. 시전 수치는 `skP(id)`가 [기본 `p` → 스킬 레벨(`mult`×(1+0.15×(L−1)), `lvl()`) → 고른 갈래(`S.br[id]=[1단계 id, 2단계 id, 3단계 id]`, 단계는 `BR_LV=[5,15,30]`) → 전설(`RT.cs.legFx`)] 순서로 만든다. 수치 바꾸기는 모두 `{k, add|mul|set}` 한 모양.
  - **전설 장비가 스킬을 바꾸는 법**: `LEG_FX[전설id]=[{skill:'whirl'|tag:'aoe'|branch:'pull', k:'hits', add:1}, …]`. `calc()`가 장착 전설의 항목을 `c.legFx`로 모으고 `skP()`가 대상 스킬·태그·갈래에 적용한다. 7-2 보조 젬도 같은 모양으로 붙인다.
  - 시전은 `cast(id)`, 언제 쓸지는 `wantCast(id,P,en)`, 시간 걸리는 효과(지연 폭발 `RT.pend`, 칼날 폭풍 `RT.storm`, 분신 `RT.clones`, 방어 `RT.guard`, 재생 `RT.regenB`, 적 `e.stun`·`e.burn`)는 `tickSkillFx(dt)`. 부가 효과가 붙는 타격은 `hitE(e,피해,P)`(기절·화상·밀침, 실제로 깎은 생명력 반환).
  - 장착 칸 `slotCount()`: 3 / Lv20 4 / Lv40 5 (`MAX_SLOTS`). 갈래 바꾸기 비용 `brCost(단계)`. 보조 스킬은 `sup:1`.
  - 보조 젬(v0.5.1): `GEMS[]`=`{id,n,req[태그|'*'],not?,nosup?,util?,fxcol?,d(k),m(k)}`, 등급 `r`(0 일반·1 희귀·2 전설, 세기 `GEM_K=[1,1.5,2.2]`). 보관 `S.gems=[{u,g,r}]`, 끼움 `S.sock[스킬id]=[u,u,u]`(칸 수 `sockCount(L)`: Lv1·10·25), `S.nextGem`. `skP()`가 갈래·전설 뒤에 `gemMods(id)`를 적용(`has:1`은 그 수치가 있는 스킬에만). 공통 효과 `gLeech·gBurn·gSlow·gStun·gBoom·gRepeat`는 `cast()`가 `RT.curP`에 두고 `hitE()`가 읽음(분열은 `RT.recast`). 드롭 `addGem()`(일반 적 1.2%, 보스 40%), 합성 `gemMerge()`/`gemAutoMerge()`(`S.sort.gemMerge`).
  - 스킬 전용 전설(v0.6): `LEG[id]`에 `sk`(바꾸는 스킬)·`slot`(부위 고정)·`br?`(갈래 전용)이 있으면 스킬 전설. 이름이 곧 장비 이름. 효과는 `LEG_FX[id]`(`fxcol`로 이펙트 색도 바꿈). 고르기 `pickLeg()`(장착 스킬의 전설 ×2, 스마트 드롭), 시험용 `mkLegItem(id,ilvl)`. 도감 `S.legSeen`/`legDexHTML()`. 가방이 차면 전설·세트 대신 약한 장비를 분해(`addLoot`).
  - 화력 비교: `node tools/skill-bench.mjs [스킬 레벨=15] [시드=3]` — 공격 스킬·갈래, 그리고 스킬+젬 조합의 최고/최저가 2배 안쪽이 목표(`GEMR=0|1|2` 젬 등급, `NOGEM=1` 젬 생략, `NOLEG=1` 전설 생략). 전설은 같은 스킬 대비 ×1.3~1.6, 전설 낀 공격 스킬끼리 2배 안쪽이 목표.

## 시뮬레이션
- `node tools/sim.mjs [게임 분=30] [시드 수=3]` — `index.html`의 스크립트를 DOM 없이 불러 `step()`을 직접 돌린다. 장비 없음 / 장비 착용(세트 끔) / 세트 착용 세 경우, 관문 돌파 시각, 같은 레벨 희귀 대비 세트 효과 크기(정적 수치), 전투 측정(같은 부위 희귀와 바꿔 3분 사냥), **관문 측정**(세트 4개·장착 스킬 전설로 다음 관문 보스를 제한 시간 동안 깎은 비율)을 출력한다.
- 목표(30분): 장비 없음 지역 1~2, 장비 착용 지역 2~3에서 첫 벽(v0.8 33.7), 세트면 분명히 더(40). 12시간: 착용 80 / 세트 80~90. 세트 4개는 관문 측정에서 같은 부위 희귀 대비 ×1.4~2.4.
- 환경변수: `MANAGE=60`(장비 정리 주기, 게임 초), `MODES=none,gear,set`, `NOENH=1`(강화 안 함), `NOTAL=1`(특성·스킬 강화 안 함), `NOLEG=1`(스킬 전설 입히지 않음), `NOEV=1`(특수 이벤트 끔), `PROBE=1`(5·10·20·30분에 잡을 수 있는 가장 높은 보스), `GATEN=15`(관문 측정 횟수), 곡선 실험 `WM=8 IG=1.085 WD=2.6 WDR=0.7 WDM=1.35`.

## 바꿀 때마다 지킬 것
1. `CHANGELOG.md` 맨 위에 버전 항목을 추가한다.
2. 밸런스를 바꾸면 `step()`을 직접 돌리는 헤드리스 시뮬레이션으로 장비 없음/장비 착용 두 경우를 비교한다.
3. 큰 변경은 브랜치와 PR로 올리고 사용자 확인을 받는다.
4. **`sw.js` 첫 줄의 캐시 이름(`ashen-v0-4-3` 식)을 버전마다 올린다.** 안 올리면 설치한 휴대폰에 옛 버전이 남는다. 헤더의 버전 표시(`v0.x.x`)도 같이 올린다.
