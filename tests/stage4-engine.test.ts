import { describe, expect, it } from 'vitest';
import { buildTeam, eff, onPitch, positionOf, pressureAt } from '@/engine/model';
import { applyDecision, createMatch, makeSub, MatchRuleError, setOffsets, simulateToEnd, stepMatch } from '@/engine/simulate';
import { buildReport } from '@/engine/report';
import { createRng } from '@/engine/rng';
import { generatePool } from '@/data/players';
import { defaultSetup } from '@/shared/team';
import { balancedSquads, mean, runBatch } from './helpers';

const N = 400;

function oneMatch(seed = 5) {
  const [sa, sb] = balancedSquads(11);
  return createMatch(seed, buildTeam('A', 'A', defaultSetup(sa), sa), buildTeam('B', 'B', defaultSetup(sb), sb));
}

describe('Motor: yapı ve olay tabanlı olma', () => {
  it('aynı tohum aynı maçı üretir, farklı tohum farklı maç', () => {
    const a = simulateToEnd(oneMatch(5));
    const b = simulateToEnd(oneMatch(5));
    const c = simulateToEnd(oneMatch(6));
    expect(a.events).toEqual(b.events);
    expect(a.events.map((e) => e.text)).not.toEqual(c.events.map((e) => e.text));
  });

  it('skor tek tek olaylardan çıkar: her gol bir şut zincirinin sonudur, sayaçlar olaylarla tutarlıdır', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const m = simulateToEnd(oneMatch(seed));
      const goals = m.events.filter((e) => e.type === 'GOAL');
      expect(goals.length).toBe(m.score[0] + m.score[1]);
      for (const g of goals) {
        expect(g.playerId).toBeTruthy();
        expect(g.xg).toBeGreaterThan(0);
        const t = m.teams[g.side!];
        expect(t.players.find((p) => p.id === g.playerId)).toBeTruthy();
      }
      for (const t of m.teams) {
        expect(t.stats.shotsOnTarget).toBeLessThanOrEqual(t.stats.shots);
        expect(t.players.reduce((s, p) => s + p.stats.goals, 0)).toBe(m.score[m.teams.indexOf(t)]);
      }
      expect(m.events[0].type).toBe('KICKOFF');
      expect(m.events.at(-1)!.type).toBe('FULLTIME');
      // Şut ve gol olayları top konumunu taşır (hangi bölgeden)
      for (const e of m.events.filter((e) => e.type === 'ATTACK' && e.xg !== undefined)) {
        expect(e.x).toBeGreaterThan(40);
        expect(e.xg).toBeGreaterThan(0);
      }
    }
  });

  it('gerçekçi maç ortalamaları: gol, şut, faul, korner makul aralıkta', () => {
    const goals: number[] = [], shots: number[] = [], fouls: number[] = [], corners: number[] = [], poss: number[] = [];
    runBatch(300, {}, {}, (m) => {
      goals.push(m.score[0] + m.score[1]);
      shots.push(m.teams[0].stats.shots + m.teams[1].stats.shots);
      fouls.push(m.teams[0].stats.fouls + m.teams[1].stats.fouls);
      corners.push(m.teams[0].stats.corners + m.teams[1].stats.corners);
      poss.push(m.teams[0].stats.possessionSeconds / (m.teams[0].stats.possessionSeconds + m.teams[1].stats.possessionSeconds));
    });
    expect(mean(goals)).toBeGreaterThan(2.0);
    expect(mean(goals)).toBeLessThan(3.6);
    expect(mean(shots)).toBeGreaterThan(18);
    expect(mean(shots)).toBeLessThan(34);
    expect(mean(fouls)).toBeGreaterThan(14);
    expect(mean(fouls)).toBeLessThan(30);
    expect(mean(corners)).toBeGreaterThan(5);
    expect(mean(poss)).toBeGreaterThan(0.4);
    expect(mean(poss)).toBeLessThan(0.6);
    // Skorlar çeşitli: 0-0'dan 5+ gole kadar farklı sonuçlar çıkar
    const distinct = new Set(goals);
    expect(distinct.size).toBeGreaterThanOrEqual(6);
  });

  it('rastgelelik tek belirleyici değil: aynı iki takım farklı sonuçlar verir ama güçlü olan ortalamada kazanır', () => {
    const pool = generatePool(77, 2, 18, 'yildizlar');
    const weakPool = generatePool(78, 2, 18, 'standart');
    const best = (p: typeof pool) => {
      const gks = p.filter((x) => x.position === 'GK').sort((a, b) => b.overall - a.overall);
      const rest = p.filter((x) => x.position !== 'GK').sort((a, b) => b.overall - a.overall);
      return [gks[0], gks[1], ...rest.slice(0, 16)];
    };
    const worst = (p: typeof pool) => {
      const gks = p.filter((x) => x.position === 'GK').sort((a, b) => a.overall - b.overall);
      const rest = p.filter((x) => x.position !== 'GK').sort((a, b) => a.overall - b.overall);
      return [gks[2], gks[3], ...rest.slice(10, 26)]; // alt-orta seviye bir takım
    };
    const strong = best(pool);
    const weak = worst(weakPool);
    let strongWins = 0, weakWins = 0, draws = 0;
    const results = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const m = simulateToEnd(createMatch(i * 31 + 1, buildTeam('S', 'S', defaultSetup(strong), strong), buildTeam('W', 'W', defaultSetup(weak), weak)));
      results.add(`${m.score[0]}-${m.score[1]}`);
      if (m.score[0] > m.score[1]) strongWins++;
      else if (m.score[0] < m.score[1]) weakWins++;
      else draws++;
    }
    expect(strongWins).toBeGreaterThan(weakWins * 2);
    expect(strongWins).toBeGreaterThan(draws);
    expect(weakWins + draws).toBeGreaterThan(0); // sürpriz sonuç mümkün
    expect(results.size).toBeGreaterThan(5);
  });
});

describe('Motor: taktik ve tahta konumları sonucu gerçekten değiştirir', () => {
  it('yüksek pres: rakibin pas isabeti düşer, top kapma artar, ama kondisyon daha hızlı düşer', () => {
    const base = { passAcc: [] as number[], wins: [] as number[], cond: [] as number[] };
    const high = { passAcc: [] as number[], wins: [] as number[], cond: [] as number[] };
    const collect = (acc: typeof base) => (m: ReturnType<typeof oneMatch>) => {
      const opp = m.teams[1];
      acc.passAcc.push(opp.stats.passesCompleted / opp.stats.passes);
      acc.wins.push(m.teams[0].stats.pressWins);
      acc.cond.push(mean(m.teams[0].players.filter((p) => p.stats.minutes > 80).map((p) => p.condition)));
    };
    runBatch(N, { tactics: { pressing: 0 } }, {}, collect(base));
    runBatch(N, { tactics: { pressing: 2 } }, {}, collect(high));
    expect(mean(high.passAcc)).toBeLessThan(mean(base.passAcc) - 0.008);
    expect(mean(high.wins)).toBeGreaterThan(mean(base.wins) * 1.2);
    expect(mean(high.cond)).toBeLessThan(mean(base.cond) - 0.05);
  });

  it('hücum anlayışı: bütün hatlarla hücum daha çok şut ve gol getirir ama daha çok gol yedirir', () => {
    const r = (mentality: number) => {
      const o = { shots: [] as number[], gf: [] as number[], ga: [] as number[], xga: [] as number[] };
      runBatch(N, { tactics: { mentality } }, {}, (m) => {
        o.shots.push(m.teams[0].stats.shots);
        o.gf.push(m.score[0]);
        o.ga.push(m.score[1]);
        o.xga.push(m.teams[1].stats.xg);
      });
      return o;
    };
    const attack = r(2);
    const defend = r(-2);
    expect(mean(attack.shots)).toBeGreaterThan(mean(defend.shots) * 1.12);
    expect(mean(attack.gf)).toBeGreaterThan(mean(defend.gf));
    expect(mean(attack.xga)).toBeGreaterThan(mean(defend.xga) * 1.02); // kontra yeme riski
  });

  it('beklerin ileri çıkması: kanat hücumu (orta) artar ama rakibin kazandığı pozisyon kalitesi de artar', () => {
    const push = (s: ReturnType<typeof defaultSetup>, squad: ReturnType<typeof balancedSquads>[0]) => {
      const byId = new Map(squad.map((p) => [p.id, p]));
      const offsets: typeof s.offsets = {};
      for (const id of s.lineup) if (['LB', 'RB'].includes(byId.get(id)!.position)) offsets[id] = { dx: 18, dy: 0 };
      return { ...s, offsets };
    };
    // Bekler gerçekten LB/RB olarak oynuyor mu? Dizilişten gelen slot rolüne bakılır.
    const measure = (variant: object) => {
      const o = { crosses: [] as number[], shots: [] as number[], oppXg: [] as number[] };
      runBatch(N, variant, {}, (m) => {
        o.crosses.push(m.events.filter((e) => e.type === 'CROSS' && e.side === 0).length);
        o.shots.push(m.teams[0].stats.shots);
        o.oppXg.push(m.teams[1].stats.xg);
      });
      return o;
    };
    const base = measure({});
    const forward = measure({
      setup: (s: ReturnType<typeof defaultSetup>, squad: ReturnType<typeof balancedSquads>[0]) => {
        const slotRoles = ['GK', 'LB', 'CB', 'CB', 'RB'];
        const offsets: typeof s.offsets = {};
        s.lineup.forEach((id, i) => {
          if (slotRoles[i] === 'LB' || slotRoles[i] === 'RB') offsets[id] = { dx: 18, dy: 0 };
        });
        void push;
        void squad;
        return { ...s, offsets };
      },
    });
    expect(mean(forward.crosses)).toBeGreaterThan(mean(base.crosses) * 1.1);
    expect(mean(forward.oppXg)).toBeGreaterThan(mean(base.oppXg) * 1.03);
  });

  it('kanatların merkeze çekilmesi: orta sayısı düşer', () => {
    const base: number[] = [], inside: number[] = [];
    runBatch(N, {}, {}, (m) => base.push(m.events.filter((e) => e.type === 'CROSS' && e.side === 0).length));
    runBatch(
      N,
      {
        setup: (s) => {
          const offsets: typeof s.offsets = {};
          // 4-3-3: 8. ve 10. sıra kanatlar; ikisi de merkeze
          offsets[s.lineup[8]] = { dx: 0, dy: 22 };
          offsets[s.lineup[10]] = { dx: 0, dy: -22 };
          return { ...s, offsets };
        },
      },
      {},
      (m) => inside.push(m.events.filter((e) => e.type === 'CROSS' && e.side === 0).length),
    );
    expect(mean(inside)).toBeLessThan(mean(base) * 0.9);
  });

  it('orta saha oyuncusunu savunmaya yaklaştırmak rakibin şut başına pozisyon kalitesini düşürür (savunma desteği)', () => {
    const perShot = (variant: object) => {
      let xg = 0, shots = 0, mine = 0;
      runBatch(N, variant, {}, (m) => {
        xg += m.teams[1].stats.xg;
        shots += m.teams[1].stats.shots;
        mine += m.teams[0].stats.shots;
      });
      return { q: xg / shots, mine: mine / N };
    };
    const base = perShot({});
    const dropped = perShot({
      setup: (s: ReturnType<typeof defaultSetup>) => {
        const offsets: typeof s.offsets = {};
        for (const i of [5, 6, 7]) offsets[s.lineup[i]] = { dx: -22, dy: 0 };
        return { ...s, offsets };
      },
    });
    expect(dropped.q).toBeLessThan(base.q * 0.985);
  });

  it('savunma çizgisi önde: rakip daha çok ofsayta düşer; geride: rakibin ara pası daha çok boşluk bulur', () => {
    const o = (line: number) => {
      const x = { off: [] as number[], through: [] as number[], oppXg: [] as number[] };
      runBatch(N, { tactics: { defensiveLine: line } }, {}, (m) => {
        x.off.push(m.teams[1].stats.offsides);
        x.through.push(m.events.filter((e) => e.type === 'THROUGH_BALL' && e.side === 1).length);
        x.oppXg.push(m.teams[1].stats.xg);
      });
      return x;
    };
    const high = o(2);
    const low = o(-2);
    expect(mean(high.off)).toBeGreaterThan(mean(low.off) * 1.3);
    // Arkaya atılan toplarda risk: yüksek çizgiye karşı ara pasları daha çok başarılı olur
    expect(mean(high.through)).toBeGreaterThan(mean(low.through) * 1.03);
  });

  it('özel markaj: markaj altındaki golcünün şut ve gol sayısı düşer', () => {
    const star = (m: ReturnType<typeof oneMatch>) => m.teams[1].players[10]; // 4-3-3'te santrfor
    const measure = (mark: boolean) => {
      const shots: number[] = [], xgs: number[] = [];
      runBatch(
        700,
        mark
          ? {
              team: (t) => {
                const stoper = t.players.filter((p) => p.role === 'CB').sort((a, b) => b.attrs.defending - a.attrs.defending)[0];
                t.tactics = { ...t.tactics, marking: { markerId: stoper.id, targetId: '__STAR__' } };
              },
            }
          : {},
        {},
        (m) => {
          shots.push(star(m).stats.shots);
          xgs.push(star(m).stats.goals);
        },
      );
      return { shots: mean(shots), goals: mean(xgs) };
    };
    // Hedef kimliği rakip santrfordur; takım nesnesi oluşurken bilinmediği için ikinci geçişte bağlarız
    const runMarked = () => {
      const shots: number[] = [], goals: number[] = [];
      for (let i = 0; i < 700; i++) {
        const [sa, sb] = balancedSquads(2000 + (i % 25));
        const a = buildTeam('A', 'A', defaultSetup(sa), sa);
        const b = buildTeam('B', 'B', defaultSetup(sb), sb);
        const target = b.players[10];
        const stoper = a.players.slice(0, 11).filter((p) => p.role === 'CB').sort((x, y) => y.attrs.defending - x.attrs.defending)[0];
        a.tactics = { ...a.tactics, marking: { markerId: stoper.id, targetId: target.id } };
        const m = simulateToEnd(createMatch(1 + i * 104729, a, b));
        shots.push(m.teams[1].players[10].stats.shots);
        goals.push(m.teams[1].players[10].stats.goals);
      }
      return { shots: mean(shots), goals: mean(goals) };
    };
    const free = measure(false);
    const marked = runMarked();
    expect(marked.shots).toBeLessThan(free.shots * 0.92);
    expect(marked.goals).toBeLessThan(free.goals);
  });

  it('kaleci kalitesi: aynı şut sayısında iyi kaleci daha az gol yer', () => {
    const o = (gk: number) => {
      const conceded: number[] = [], sot: number[] = [];
      runBatch(N, {}, { team: (t) => { const k = t.players.find((p) => p.role === 'GK')!; k.attrs = { ...k.attrs, goalkeeping: gk }; } }, (m) => {
        conceded.push(m.score[0]);
        sot.push(m.teams[0].stats.shotsOnTarget);
      });
      return { conceded: mean(conceded), sot: mean(sot) };
    };
    const great = o(92);
    const poor = o(35);
    expect(Math.abs(great.sot - poor.sot)).toBeLessThan(1.2);
    expect(great.conceded).toBeLessThan(poor.conceded * 0.7);
  });

  it('şutçu kalitesi: iyi şut çeken oyuncunun şutu daha çok gole döner', () => {
    const o = (shooting: number) => {
      const goals: number[] = [], shots: number[] = [];
      runBatch(N, { team: (t) => { for (const p of t.players) p.attrs = { ...p.attrs, shooting }; } }, {}, (m) => {
        goals.push(m.score[0]);
        shots.push(m.teams[0].stats.shots);
      });
      return mean(goals) / mean(shots);
    };
    expect(o(90)).toBeGreaterThan(o(45) * 1.4);
  });

  it('yanlış mevki: santrfor stoperde oynatılınca verim düşer ve takım daha çok gol yer', () => {
    const squadRun = (swap: boolean) => {
      const conceded: number[] = [];
      for (let i = 0; i < 500; i++) {
        const [sa, sb] = balancedSquads(2000 + (i % 25));
        const setup = defaultSetup(sa);
        if (swap) {
          // İki stoper yerine iki santrfor oynat
          const sts = sa.filter((p) => p.position === 'ST' && setup.lineup.includes(p.id) === false).slice(0, 2);
          const cbSlots = setup.lineup.map((id, idx) => (sa.find((p) => p.id === id)!.position === 'CB' ? idx : -1)).filter((x) => x >= 0).slice(0, 2);
          cbSlots.forEach((slot, k) => {
            if (sts[k]) setup.lineup[slot] = sts[k].id;
          });
          setup.bench = sa.map((p) => p.id).filter((id) => !setup.lineup.includes(id));
          setup.captainId = setup.penaltyId = setup.freeKickId = setup.cornerId = setup.lineup.find((id) => sa.find((p) => p.id === id)!.position !== 'GK')!;
        }
        const m = simulateToEnd(createMatch(7 + i * 977, buildTeam('A', 'A', setup, sa), buildTeam('B', 'B', defaultSetup(sb), sb)));
        conceded.push(m.score[1]);
      }
      return mean(conceded);
    };
    const [sa] = balancedSquads(2000);
    const st = sa.find((p) => p.position === 'ST')!;
    const asSt = buildTeam('A', 'A', defaultSetup(sa), sa).players.find((p) => p.id === st.id)!;
    asSt.role = 'CB';
    expect(eff(asSt, 'defending')).toBeLessThan(st.attrs.defending * 0.8);
    expect(squadRun(true)).toBeGreaterThan(squadRun(false));
  });

  it('kırmızı kart: 10 kişi kalan takım daha az gol atar, daha çok gol yer', () => {
    const o = (ten: boolean) => {
      const gf: number[] = [], ga: number[] = [];
      runBatch(N, { team: (t) => { if (ten) { const p = t.players.find((x) => x.role === 'CM')!; p.onPitch = false; p.sentOff = true; } } }, {}, (m) => {
        gf.push(m.score[0]);
        ga.push(m.score[1]);
      });
      return mean(gf) - mean(ga);
    };
    expect(o(true)).toBeLessThan(o(false) - 0.15);
  });
});

describe('Motor: konum modeli ve baskı', () => {
  it('oyuncular topa göre kayar: top hücumdayken blok ileri, savunmadayken geri gelir', () => {
    const m = oneMatch(3);
    const p = m.teams[0].players.find((x) => x.role === 'CM')!;
    m.ball.side = 0; m.ball.x = 75; m.ball.y = 50;
    const att = positionOf(m, 0, p).x;
    m.ball.side = 1; m.ball.x = 75; m.ball.y = 50; // rakip hücumda (kendi çerçevesinde 75)
    const def = positionOf(m, 0, p).x;
    expect(att).toBeGreaterThan(def + 8);
  });

  it('baskı: rakip oyuncuya yaklaştıkça artar, pres seviyesiyle büyür', () => {
    const m = oneMatch(3);
    const low = pressureAt(m, 0, 50, 50);
    m.teams[1].tactics = { ...m.teams[1].tactics, pressing: 2 };
    const high = pressureAt(m, 0, 50, 50);
    expect(high).toBeGreaterThan(low);
    expect(pressureAt(m, 0, 50, 50)).toBeGreaterThan(pressureAt(m, 0, 10, 5));
  });

  it('taktik tahtasında sürüklenen oyuncunun konumu motorda anında değişir', () => {
    const m = oneMatch(3);
    const rb = m.teams[0].players[4];
    const before = positionOf(m, 0, rb).x;
    setOffsets(m, 0, { [rb.id]: { dx: 15, dy: 0 } });
    expect(positionOf(m, 0, rb).x).toBeGreaterThan(before + 10);
    setOffsets(m, 0, { [rb.id]: { dx: 99, dy: 0 } });
    expect(m.teams[0].offsets[rb.id].dx).toBe(25); // sınır
  });
});

describe('Kritik kararlar ve oyuncu değişikliği', () => {
  it('kararlar rastgele çıkmaz: yalnızca koşul oluştuğunda ve bekleme süresine uyarak tetiklenir', () => {
    let offers = 0;
    for (let i = 0; i < 150; i++) {
      const m = oneMatch(100 + i);
      const seen = new Map<string, number>();
      while (!m.finished) {
        stepMatch(m);
        for (const side of [0, 1] as const) {
          const d = m.pendingDecisions[side];
          if (!d || seen.has(d.id)) continue;
          seen.set(d.id, m.clock);
          offers++;
          const minute = Math.floor(d.createdAt / 60) + 1;
          const diff = m.score[side] - m.score[1 - side];
          if (d.kind === 'behind_late') { expect(diff).toBeLessThan(0); expect(minute).toBeGreaterThanOrEqual(70); }
          if (d.kind === 'late_draw') { expect(diff).toBe(0); expect(minute).toBeGreaterThanOrEqual(85); }
          if (d.kind === 'protect_lead') { expect(diff).toBeGreaterThan(0); expect(minute).toBeGreaterThanOrEqual(78); }
          if (d.kind === 'opp_red') expect(onPitch(m.teams[1 - side]).length).toBeLessThan(11);
          if (d.kind === 'star_threat') expect(m.teams[side].threatLog.filter((t) => d.createdAt - t.clock <= 900).length).toBeGreaterThanOrEqual(4);
          if (d.kind === 'tired') expect(minute).toBeGreaterThanOrEqual(55);
          expect(d.options.length).toBeGreaterThanOrEqual(2);
        }
      }
      // Aynı türden iki karar arasında en az 12 dakika vardır
      const byKind = new Map<string, number[]>();
      for (const [id, clock] of seen) {
        const [side, kind] = id.split('-');
        if (kind === 'opp_red') continue; // rakip kırmızı kart her kart için ayrı tetiklenir
        const k = `${side}:${kind}`;
        byKind.set(k, [...(byKind.get(k) ?? []), clock]);
      }
      for (const times of byKind.values()) for (let k = 1; k < times.length; k++) expect(times[k] - times[k - 1]).toBeGreaterThanOrEqual(12 * 60 - 1);
    }
    expect(offers).toBeGreaterThan(30); // anlamlı sıklıkta ama maç başına birkaç tane
    expect(offers / 150).toBeLessThan(6.5);
  });

  it('geride, 70. dakikada "hepsini hücuma sür" kararı gol ihtimalini artırır ama kontra yeme riskini de artırır', () => {
    let samples = 0;
    const scenario = (choice: 'allout' | 'keep') => {
      const gf: number[] = [], ga: number[] = [];
      for (let i = 0; i < 500; i++) {
        const [sa, sb] = balancedSquads(2000 + (i % 25));
        const m = createMatch(900 + i * 31, buildTeam('A', 'A', defaultSetup(sa), sa), buildTeam('B', 'B', defaultSetup(sb), sb));
        m.half = 2; m.clock = 70 * 60; m.score = [0, 1];
        // 70. dakikada, 0-1 geride: karar hemen tetiklenmeli (bir gol olursa örnek atlanır)
        stepMatch(m);
        const offer = m.pendingDecisions[0];
        if (m.score[0] !== 0 || m.score[1] !== 1 || offer?.kind !== 'behind_late') continue;
        samples++;
        applyDecision(m, 0, offer.id, choice);
        simulateToEnd(m);
        gf.push(m.score[0]);
        ga.push(m.score[1] - 1);
      }
      return { gf: mean(gf), ga: mean(ga) };
    };
    const keep = scenario('keep');
    const allout = scenario('allout');
    expect(samples).toBeGreaterThan(800);
    expect(allout.gf).toBeGreaterThan(keep.gf * 1.12);
    expect(allout.ga).toBeGreaterThan(keep.ga * 1.1);
  });

  it('son dakikalarda beraberlikte "kaleyi kapat" daha az, "tüm riskler" daha çok gol getirir', () => {
    let samples = 0;
    const scenario = (choice: 'risk' | 'hold') => {
      const gf: number[] = [], ga: number[] = [];
      for (let i = 0; i < 700; i++) {
        const [sa, sb] = balancedSquads(2000 + (i % 25));
        const m = createMatch(300 + i * 17, buildTeam('A', 'A', defaultSetup(sa), sa), buildTeam('B', 'B', defaultSetup(sb), sb));
        m.half = 2; m.clock = 85 * 60; m.score = [1, 1];
        // Bu dakikada yalnızca 5 dakika kalır; etkiyi görmek için maçı biraz uzatalım
        m.halfLength[1] = 85 * 60 + 15 * 60;
        stepMatch(m);
        const offer = m.pendingDecisions[0];
        if (m.score[0] !== 1 || m.score[1] !== 1 || offer?.kind !== 'late_draw') continue; // araya gol/kart girdiyse örnek atlanır
        samples++;
        applyDecision(m, 0, offer.id, choice);
        simulateToEnd(m);
        gf.push(m.score[0] - 1);
        ga.push(m.score[1] - 1);
      }
      return { gf: mean(gf), ga: mean(ga) };
    };
    const risk = scenario('risk');
    const hold = scenario('hold');
    expect(samples).toBeGreaterThan(1000);
    expect(risk.gf).toBeGreaterThan(hold.gf);
    expect(risk.ga).toBeGreaterThan(hold.ga * 0.95);
    expect(hold.ga).toBeLessThan(risk.ga * 1.05 + 0.01);
  });

  it('oyuncu değişikliği: kurallar sunucuda uygulanır, yeni oyuncu taze kondisyonla girer', () => {
    const m = oneMatch(9);
    const t = m.teams[0];
    const out = t.players[8];
    out.condition = 0.3;
    const bench = t.players.find((p) => !p.onPitch && p.position !== 'GK')!;
    makeSub(m, 0, out.id, bench.id);
    expect(bench.onPitch).toBe(true);
    expect(bench.condition).toBe(1);
    expect(bench.role).toBe(out.role);
    expect(out.onPitch).toBe(false);
    expect(t.subsLeft).toBe(4);
    expect(() => makeSub(m, 0, out.id, bench.id)).toThrow(MatchRuleError); // çıkan geri giremez, giren zaten sahada
    const gk = t.players[0];
    const fieldBench = t.players.find((p) => !p.onPitch && p.enteredAt === null && p.position !== 'GK')!;
    expect(() => makeSub(m, 0, gk.id, fieldBench.id)).toThrow(/kaleci/);
    // Beş değişiklik sınırı
    let guard = 0;
    while (t.subsLeft > 0 && guard++ < 10) {
      const o = t.players.find((p) => p.onPitch && p.role !== 'GK')!;
      const i = t.players.find((p) => !p.onPitch && !p.sentOff && p.enteredAt === null && p.position !== 'GK');
      if (!i) break;
      makeSub(m, 0, o.id, i.id);
    }
    expect(t.subsLeft).toBe(0);
    const o = t.players.find((p) => p.onPitch && p.role !== 'GK')!;
    const i = t.players.find((p) => !p.onPitch && !p.sentOff && p.enteredAt === null && p.position !== 'GK');
    if (i) expect(() => makeSub(m, 0, o.id, i.id)).toThrow(/hakkın/);
  });

  it('yorgun oyuncu değişikliği kondisyonu toparlar ve yeni oyuncunun etkin özelliği daha yüksektir', () => {
    const m = oneMatch(9);
    const p = m.teams[0].players[6];
    p.condition = 0.3;
    const tired = eff(p, 'passing');
    p.condition = 1;
    expect(eff(p, 'passing')).toBeGreaterThan(tired * 1.15);
  });
});

describe('Maç raporu', () => {
  it('rapor sahadaki katkılardan üretilir: golcüler ve kaleciler yüksek puan alır, MOTM listede ve puanlar sınırlıdır', () => {
    const all: number[] = [], scorers: number[] = [], zero: number[] = [];
    for (let seed = 1; seed <= 40; seed++) {
      const m = simulateToEnd(oneMatch(seed));
      const r = buildReport(m);
      expect(r.score).toEqual(m.score);
      expect(r.goals.length).toBe(m.score[0] + m.score[1]);
      expect(r.possession[0] + r.possession[1]).toBe(100);
      for (const p of r.players) {
        expect(p.rating).toBeGreaterThanOrEqual(3);
        expect(p.rating).toBeLessThanOrEqual(10);
        all.push(p.rating);
        if (p.goals > 0) scorers.push(p.rating);
        if (p.goals === 0 && p.assists === 0 && p.shots === 0) zero.push(p.rating);
      }
      const motm = r.players.find((p) => p.id === r.motmId)!;
      expect(motm).toBeTruthy();
      expect(motm.rating).toBe(Math.max(...r.players.map((p) => p.rating)));
    }
    expect(mean(scorers)).toBeGreaterThan(mean(all) + 0.8);
    expect(mean(scorers)).toBeGreaterThan(mean(zero) + 0.8);
    expect(mean(all)).toBeGreaterThan(6.0);
    expect(mean(all)).toBeLessThan(7.2);
  });
});

describe('Rastgele sayı üreteci', () => {
  it('tohumlu ve düzgün dağılımlı', () => {
    const a = createRng(1), b = createRng(1);
    expect([a.next(), a.next(), a.next()]).toEqual([b.next(), b.next(), b.next()]);
    const xs = Array.from({ length: 5000 }, () => a.next());
    expect(mean(xs)).toBeGreaterThan(0.47);
    expect(mean(xs)).toBeLessThan(0.53);
  });
});

describe('Yedeksiz (11 kişilik) kadrolar', () => {
  it('yedek olmadan maç sorunsuz biter, kararlar olmayan yedeği önermez', () => {
    const [a, b] = balancedSquads(4242);
    for (let i = 0; i < 20; i++) {
      const pick = (squad: typeof a) => {
        const s = defaultSetup(squad);
        return squad.filter((p) => s.lineup.includes(p.id));
      };
      const sa = pick(a);
      const sb = pick(b);
      const m = createMatch(900 + i, buildTeam('A', 'A', defaultSetup(sa), sa), buildTeam('B', 'B', defaultSetup(sb), sb));
      simulateToEnd(m);
      expect(m.finished).toBe(true);
      expect(m.events.filter((e) => e.type === 'SUB')).toHaveLength(0);
    }
  });
});

describe('Motor ayrıntıları: sakatlık, direk, gol türü', () => {
  it('sakatlıklar seyrek ama gerçekçi sıklıkta olur; yedek varsa otomatik değişiklik yapılır', () => {
    let injuries = 0;
    let woodwork = 0;
    let goals = 0;
    const n = 120;
    runBatch(n, {}, {}, (m) => {
      const inj = m.events.filter((e) => e.type === 'INJURY');
      injuries += inj.length;
      woodwork += m.events.filter((e) => e.type === 'WOODWORK').length;
      goals += m.score[0] + m.score[1];
      for (const e of inj) {
        const team = m.teams[e.side!];
        const p = team.players.find((x) => x.id === e.playerId)!;
        expect(p.injured).toBe(true);
        const idx = m.events.indexOf(e);
        const next = m.events[idx + 1];
        // Değişiklik hakkı ve yedek varsa hemen değişiklik gelir
        if (next?.type === 'SUB') expect(next.otherId).toBe(p.id);
        else expect(p.onPitch || p.sentOff).toBe(true);
      }
      for (const g of m.events.filter((e) => e.type === 'GOAL')) expect(g.text).toMatch(/gol(ü)?\.|Gol/);
    });
    expect(injuries / n).toBeGreaterThan(0.1);
    expect(injuries / n).toBeLessThan(1.2);
    expect(woodwork / n).toBeGreaterThan(0.2);
    expect(goals / n).toBeGreaterThan(1.8);
    expect(goals / n).toBeLessThan(3.6);
  });

  it('gol anlatımı skor durumunu söyler', () => {
    runBatch(30, {}, {}, (m) => {
      for (const g of m.events.filter((e) => e.type === 'GOAL')) expect(g.text).toMatch(/öne geçti|eşitledi|farkı/);
    });
  });
});
