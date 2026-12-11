// Kritik anlar: maçın durumuna göre tetiklenen teknik direktör kararları.
// Her seçenek, motorun aynı formüllerinde kullanılan taktik ayarlarını değiştirir; ayrı bir "hile" yoktur.
import { POSITION_GROUP, type Position } from '@/shared/football';
import type { Tactics } from '@/shared/team';
import { clamp, eff, onPitch, outfield } from './model';
import type { EnginePlayer, EngineTeam, MatchState, Side } from './types';

export interface DecisionPatch {
  tactics?: Partial<Tactics>;
  /** Mevkiye göre konum kaydırması (saha birimi): hangi mevkiler hangi yöne */
  shiftRoles?: { roles: Position[]; dx?: number; dy?: number }[];
  /** Savunmacıları (STP) merkeze yaklaştır */
  compactCenterBacks?: boolean;
  /** Önerilen oyuncu değişikliği */
  sub?: { outId: string; inId: string };
  /** Hedef oyuncuya özel markaj */
  markTarget?: string;
}

export interface DecisionOption {
  id: string;
  label: string;
  hint: string;
  patch: DecisionPatch;
}

export interface DecisionOffer {
  id: string;
  kind: 'behind_late' | 'star_threat' | 'tired' | 'opp_red' | 'late_draw' | 'protect_lead';
  side: Side;
  title: string;
  description: string;
  options: DecisionOption[];
  createdAt: number;
  expiresAt: number;
}

export const DECISION_COOLDOWN = 12 * 60;
export const DECISION_WINDOW = 5 * 60;
const MIN_GAP = 8 * 60;

const keepOnly = (id: string, label: string, hint = 'Mevcut taktikle devam et'): DecisionOption => ({ id, label, hint, patch: {} });

const minute = (s: MatchState) => Math.floor(s.clock / 60) + 1;

function bestSubFor(team: EngineTeam, out: EnginePlayer): EnginePlayer | null {
  const bench = team.players.filter((p) => !p.onPitch && !p.sentOff && p.enteredAt === null);
  const need = out.role === 'GK' ? bench.filter((p) => p.position === 'GK') : bench.filter((p) => p.position !== 'GK');
  if (!need.length) return null;
  return need.sort((a, b) => b.attrs[bestKey(out.role)] - a.attrs[bestKey(out.role)])[0];
}
const bestKey = (r: Position) => (POSITION_GROUP[r] === 'DEF' ? 'defending' : POSITION_GROUP[r] === 'MID' ? 'passing' : 'shooting') as 'defending' | 'passing' | 'shooting';

/** Her çağrıda, koşulu oluşmuş ve bekleme süresi geçmiş en önemli kararı üretir */
export function evaluateDecisions(state: MatchState): void {
  for (const side of [0, 1] as Side[]) {
    if (state.pendingDecisions[side]) {
      if (state.clock >= state.pendingDecisions[side]!.expiresAt) state.pendingDecisions[side] = null;
      continue;
    }
    const team = state.teams[side];
    const opp = state.teams[(1 - side) as Side];
    const m = minute(state);
    const diff = state.score[side] - state.score[(1 - side) as Side];
    // Aynı takıma iki karar arasında en az 8 dakika; aynı tür karar 12 dakikada bir
    const lastAny = state.decisionCooldowns[`${side}:any`] ?? -1e9;
    const ready = (kind: string) =>
      lastAny + MIN_GAP <= state.clock && (state.decisionCooldowns[`${side}:${kind}`] ?? -1e9) + DECISION_COOLDOWN <= state.clock;
    const offer = (kind: DecisionOffer['kind'], title: string, description: string, options: DecisionOption[]) => {
      state.pendingDecisions[side] = {
        id: `${side}-${kind}-${Math.floor(state.clock)}`,
        kind,
        side,
        title,
        description,
        options,
        createdAt: state.clock,
        expiresAt: state.clock + DECISION_WINDOW,
      };
      state.decisionCooldowns[`${side}:${kind}`] = state.clock;
      state.decisionCooldowns[`${side}:any`] = state.clock;
    };

    // Önce kırmızı kart ve yıldız tehdidi (en acil), sonra skor durumu, sonra yorgunluk
    const oppLost = 11 - onPitch(opp).length;
    if (oppLost > 0 && !state.decisionCooldowns[`${side}:opp_red:${oppLost}`]) {
      state.decisionCooldowns[`${side}:opp_red:${oppLost}`] = state.clock;
      offer('opp_red', 'Rakip eksik oynuyor', `${opp.name} ${11 - oppLost + 0} kişi kaldı. Bu üstünlüğü nasıl kullanacaksın?`, [
        { id: 'attack', label: 'Hücumu artır', hint: 'Hücum anlayışı +1, tempo +1', patch: { tactics: { mentality: clamp(team.tactics.mentality + 1, -2, 2), tempo: clamp(team.tactics.tempo + 1, -2, 2) } } },
        { id: 'width', label: 'Oyun genişliğini artır', hint: 'Kanatlardan boşluk ara', patch: { tactics: { width: 2 }, shiftRoles: [{ roles: ['LB', 'RB', 'LW', 'RW'], dx: 4 }] } },
        { id: 'allout', label: 'Daha fazla oyuncuyu ileri gönder', hint: 'Orta saha ileri, savunma çizgisi önde', patch: { tactics: { mentality: clamp(team.tactics.mentality + 2, -2, 2), defensiveLine: clamp(team.tactics.defensiveLine + 1, -2, 2) }, shiftRoles: [{ roles: ['CM', 'DM', 'AM'], dx: 6 }] } },
        keepOnly('keep', 'Mevcut taktikle devam et'),
      ]);
      continue;
    }

    // Rakibin yıldızı: son 15 dakikada en az 3 şut/pozisyon
    const recent = team.threatLog.filter((t) => state.clock - t.clock <= 15 * 60);
    team.threatLog = recent;
    const counts = new Map<string, number>();
    for (const t of recent) counts.set(t.playerId, (counts.get(t.playerId) ?? 0) + 1);
    const star = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (star && star[1] >= 4 && ready('star_threat')) {
      const target = opp.players.find((p) => p.id === star[0])!;
      const marker = outfield(team)
        .filter((p) => POSITION_GROUP[p.role] === 'DEF')
        .sort((a, b) => eff(b, 'defending') - eff(a, 'defending'))[0];
      offer('star_threat', `${target.name} etkili`, `${target.name} son 15 dakikada ${star[1]} kez şut pozisyonuna girdi.`, [
        { id: 'mark', label: 'Özel markaj uygula', hint: marker ? `${marker.name} onu takip eder` : 'En iyi savunmacı onu takip eder', patch: marker ? { markTarget: target.id, tactics: { marking: { markerId: marker.id, targetId: target.id } } } : {} },
        { id: 'deep', label: 'Savunma çizgisini geriye çek', hint: 'Arkada boşluk kalmaz, pres azalır', patch: { tactics: { defensiveLine: clamp(team.tactics.defensiveLine - 2, -2, 2) } } },
        { id: 'compact', label: 'Stoperleri daha yakın oynat', hint: 'Merkez kalabalıklaşır, kanatlar açılır', patch: { compactCenterBacks: true } },
        { id: 'hard', label: 'Savunma anlayışını sertleştir', hint: 'Top kazanma artar, faul ve kart riski de artar', patch: { tactics: { defensiveStyle: 'sert' } } },
        keepOnly('keep', 'Mevcut taktikle devam et'),
      ]);
      continue;
    }

    // Geride
    if (m >= 70 && diff < 0 && ready('behind_late')) {
      offer('behind_late', `${m}. dakika, ${-diff} gol geride`, 'Skoru çevirmek için risk alma zamanı.', [
        { id: 'allout', label: 'Bütün hatlarla hücuma çık', hint: 'Gol ihtimali artar, kontra yeme riski büyür', patch: { tactics: { mentality: 2, defensiveLine: clamp(team.tactics.defensiveLine + 1, -2, 2), counter: false } } },
        { id: 'press', label: 'Presi maksimuma çıkar', hint: 'Top kazanma artar, kondisyon hızla düşer', patch: { tactics: { pressing: 2 } } },
        { id: 'fast', label: 'Daha hızlı pas yap', hint: 'Tempo +2, direkt oyun', patch: { tactics: { tempo: 2, passing: 'direkt' } } },
        { id: 'wings', label: 'Kanat oyuncularını ileri gönder', hint: 'Orta sayısı artar, bek arkası boşalır', patch: { tactics: { width: 2 }, shiftRoles: [{ roles: ['LB', 'RB', 'LW', 'RW'], dx: 8 }] } },
        keepOnly('keep', 'Mevcut taktikle devam et'),
      ]);
      continue;
    }

    // Son dakikalar, beraberlik
    if (m >= 85 && diff === 0 && ready('late_draw')) {
      offer('late_draw', `${m}. dakika, skor eşit`, 'Beraberliğe razı mısın, yoksa galibiyet için risk mi alacaksın?', [
        { id: 'risk', label: 'Galibiyet için bütün riskleri al', hint: 'Hücum anlayışı maksimum, savunma önde', patch: { tactics: { mentality: 2, pressing: 2, tempo: 2, defensiveLine: clamp(team.tactics.defensiveLine + 2, -2, 2) } } },
        { id: 'hold', label: 'Savunmaya çekil, beraberliği koru', hint: 'Geriye çekil, tempoyu düşür', patch: { tactics: { mentality: -2, tempo: -2, defensiveLine: -2, pressing: -1 } } },
        keepOnly('keep', 'Mevcut taktikle devam et'),
      ]);
      continue;
    }

    // Önde
    if (m >= 78 && diff > 0 && ready('protect_lead')) {
      offer('protect_lead', `${m}. dakika, ${diff} gol önde`, 'Skoru nasıl koruyacaksın?', [
        { id: 'park', label: 'Kaleyi kapat', hint: 'Savunma çizgisi geride, tempo düşük', patch: { tactics: { mentality: -2, defensiveLine: -2, tempo: -1 } } },
        { id: 'counter', label: 'Kontra atakla oyna', hint: 'Geride bekle, hızlı çık', patch: { tactics: { mentality: -1, counter: true, defensiveLine: -1 } } },
        keepOnly('keep', 'Mevcut taktikle devam et'),
      ]);
      continue;
    }

    // Yorgun oyuncu
    if (m >= 55 && team.subsLeft > 0 && ready('tired')) {
      const tired = outfield(team)
        .filter((p) => p.condition < 0.55)
        .sort((a, b) => a.condition - b.condition)[0];
      const inn = tired ? bestSubFor(team, tired) : null;
      if (tired && inn) {
        offer('tired', `${tired.name} yoruldu`, `${tired.name} kondisyonu %${Math.round(tired.condition * 100)}'e düştü. ${inn.name} yedekte hazır.`, [
          { id: 'sub', label: `${tired.shortName} çıksın, ${inn.shortName} girsin`, hint: 'Oyuncu değişikliği yap', patch: { sub: { outId: tired.id, inId: inn.id } } },
          keepOnly('keep', 'Oyuncuyla devam et'),
        ]);
      }
    }
  }
}
