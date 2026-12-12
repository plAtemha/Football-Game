// Kurgusal futbolcu havuzu üreticisi. Her oda kendi tohumundan (seed) kendi havuzunu üretir.
// Reytingler ve özellikler sabittir: sezon boyunca hiç değişmez (gelişim yok).
import { createRng, type Rng } from '@/engine/rng';
import { computeOverall, POSITION_GROUP, type Attributes, type Player, type Position } from '@/shared/football';
import { maxGroupNeeds } from '@/shared/squad-rules';
import type { PlayerPool } from '@/shared/types';

const FIRST: Record<string, string[]> = {
  TR: ['Emre', 'Burak', 'Mert', 'Kerem', 'Arda', 'Yusuf', 'Ozan', 'Baran', 'Efe', 'Kaan', 'Tolga', 'Serkan', 'Onur', 'Umut', 'Furkan', 'Berk', 'Doruk', 'Alper', 'Cenk', 'Hakan', 'Volkan', 'Sinan', 'Taylan', 'Eren'],
  BR: ['Thiago', 'Rafael', 'Lucas', 'Matheus', 'Gabriel', 'Diego', 'Bruno', 'Caio', 'Renan', 'Felipe', 'Igor', 'Vitor'],
  ES: ['Pablo', 'Sergio', 'Álvaro', 'Iker', 'Marcos', 'Adrián', 'Javier', 'Raúl', 'Hugo', 'Nacho'],
  FR: ['Lucas', 'Théo', 'Antoine', 'Hugo', 'Maxime', 'Julien', 'Bastien', 'Yanis', 'Kylian', 'Rayan'],
  DE: ['Lukas', 'Jonas', 'Felix', 'Niklas', 'Leon', 'Tim', 'Florian', 'Moritz', 'Jannik', 'Kai'],
  IT: ['Marco', 'Luca', 'Matteo', 'Davide', 'Federico', 'Alessio', 'Simone', 'Lorenzo', 'Riccardo'],
  EN: ['Jack', 'Harry', 'Callum', 'Mason', 'Reece', 'Jordan', 'Kieran', 'Owen', 'Ryan', 'Connor'],
  NL: ['Daan', 'Sem', 'Jesse', 'Bram', 'Thijs', 'Ruben', 'Stijn', 'Joris'],
  AR: ['Facundo', 'Nicolás', 'Gonzalo', 'Lautaro', 'Agustín', 'Emiliano', 'Franco', 'Tomás'],
  PT: ['João', 'Diogo', 'Rúben', 'Tiago', 'Gonçalo', 'André', 'Nuno'],
  AF: ['Moussa', 'Ibrahima', 'Youssef', 'Amadou', 'Sadio', 'Kwame', 'Samuel', 'Cheikh', 'Idrissa'],
};
const LAST: Record<string, string[]> = {
  TR: ['Yılmaz', 'Kaya', 'Demir', 'Şahin', 'Çelik', 'Aydın', 'Öztürk', 'Arslan', 'Doğan', 'Kılıç', 'Aslan', 'Koç', 'Kurt', 'Özkan', 'Polat', 'Erdem', 'Tekin', 'Karaca', 'Bulut', 'Güneş', 'Yavuz', 'Akın', 'Toprak', 'Sezer'],
  BR: ['Silva', 'Souza', 'Costa', 'Oliveira', 'Pereira', 'Almeida', 'Ribeiro', 'Carvalho', 'Moraes', 'Barbosa'],
  ES: ['García', 'Moreno', 'Navarro', 'Ruiz', 'Ortega', 'Castro', 'Herrera', 'Molina', 'Romero', 'Vidal'],
  FR: ['Martin', 'Bernard', 'Lefèvre', 'Moreau', 'Laurent', 'Girard', 'Roux', 'Fournier', 'Mercier', 'Blanc'],
  DE: ['Müller', 'Schmidt', 'Becker', 'Wagner', 'Hoffmann', 'Krüger', 'Neumann', 'Braun', 'Zimmermann', 'Vogel'],
  IT: ['Rossi', 'Bianchi', 'Romano', 'Ricci', 'Marino', 'Greco', 'Conti', 'Gallo', 'Mancini', 'Lombardi'],
  EN: ['Walker', 'Wright', 'Hughes', 'Turner', 'Cooper', 'Ward', 'Morris', 'Bennett', 'Palmer', 'Hayes'],
  NL: ['de Vries', 'Bakker', 'Visser', 'Smit', 'Meijer', 'de Boer', 'Mulder', 'Bos'],
  AR: ['Fernández', 'López', 'Sosa', 'Acosta', 'Medina', 'Benítez', 'Rojas', 'Ponce'],
  PT: ['Santos', 'Ferreira', 'Rodrigues', 'Gomes', 'Lopes', 'Marques', 'Pinto'],
  AF: ['Diallo', 'Traoré', 'Koné', 'Mensah', 'Ndiaye', 'Camara', 'Owusu', 'Sarr', 'Touré'],
};
const NATIONS = Object.keys(FIRST);
const NATION_WEIGHT: Record<string, number> = { TR: 5, BR: 2, ES: 2, FR: 2, DE: 2, IT: 1.5, EN: 1.5, NL: 1, AR: 1, PT: 1, AF: 1.5 };

/** Mevkiye göre her özelliğin genel seviyeden sapması */
const PROFILE: Record<Position, Attributes> = {
  GK: { pace: -25, shooting: -40, passing: -15, dribbling: -30, defending: -30, physical: -5, stamina: -10, goalkeeping: 4 },
  CB: { pace: -8, shooting: -25, passing: -8, dribbling: -15, defending: 4, physical: 3, stamina: -2, goalkeeping: -60 },
  LB: { pace: 3, shooting: -18, passing: -3, dribbling: -4, defending: 0, physical: -5, stamina: 4, goalkeeping: -60 },
  RB: { pace: 3, shooting: -18, passing: -3, dribbling: -4, defending: 0, physical: -5, stamina: 4, goalkeeping: -60 },
  DM: { pace: -8, shooting: -10, passing: 0, dribbling: -6, defending: 2, physical: 2, stamina: 4, goalkeeping: -60 },
  CM: { pace: -4, shooting: -5, passing: 3, dribbling: 0, defending: -6, physical: -3, stamina: 4, goalkeeping: -60 },
  AM: { pace: -2, shooting: 0, passing: 3, dribbling: 3, defending: -25, physical: -10, stamina: -2, goalkeeping: -60 },
  LW: { pace: 5, shooting: -3, passing: -4, dribbling: 4, defending: -28, physical: -10, stamina: 0, goalkeeping: -60 },
  RW: { pace: 5, shooting: -3, passing: -4, dribbling: 4, defending: -28, physical: -10, stamina: 0, goalkeeping: -60 },
  ST: { pace: 0, shooting: 3, passing: -10, dribbling: -3, defending: -35, physical: 0, stamina: -3, goalkeeping: -60 },
};

const POSITION_SHARE: [Position, number][] = [
  ['GK', 0.1], ['CB', 0.17], ['LB', 0.07], ['RB', 0.07], ['DM', 0.09],
  ['CM', 0.13], ['AM', 0.08], ['LW', 0.08], ['RW', 0.08], ['ST', 0.13],
];

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export const MIN_PRICE = 200_000;

export function marketValue(overall: number, age: number): number {
  const ageF = age <= 21 ? 1.25 : age <= 29 ? 1 : age <= 32 ? 0.75 : 0.5;
  const v = 400_000 * Math.pow(1.17, overall - 60) * ageF;
  return Math.max(MIN_PRICE, Math.round(v / 100_000) * 100_000);
}

/** Açık artırmada başlangıç fiyatı: piyasa değerinin yarısı */
export function startingPrice(p: Player): number {
  return Math.max(MIN_PRICE, Math.round((p.value * 0.5) / 100_000) * 100_000);
}

function makePlayer(rng: Rng, id: string, position: Position, level: number, used: Set<string>): Player {
  let name = '';
  let nationality = '';
  for (let tries = 0; tries < 50; tries++) {
    nationality = rng.weighted(NATIONS, (n) => NATION_WEIGHT[n]);
    name = `${rng.pick(FIRST[nationality])} ${rng.pick(LAST[nationality])}`;
    if (!used.has(name)) break;
  }
  used.add(name);
  const parts = name.split(' ');
  const shortName = parts.length > 1 ? `${parts[0][0]}. ${parts.slice(1).join(' ')}` : name;
  const age = clamp(Math.round(rng.normal(26, 4)), 18, 36);
  const prof = PROFILE[position];
  const attrs = {} as Attributes;
  for (const k of Object.keys(prof) as (keyof Attributes)[]) {
    attrs[k] = Math.round(clamp(level + prof[k] + rng.normal(0, 5), 15, 97));
  }
  const overall = computeOverall(position, attrs);
  return { id, name, shortName, age, position, overall, value: marketValue(overall, age), attrs, nationality };
}

export function poolSize(teams: number, squadSize: number, pool: PlayerPool): number {
  const factor = pool === 'genis' ? 1.7 : 1.3;
  return Math.ceil(teams * squadSize * factor);
}

/** Odaya özel futbolcu havuzu üretir. Her takım için en az 2 kaleci garanti edilir. */
export function generatePool(seed: number, teams: number, squadSize: number, pool: PlayerPool): Player[] {
  const rng = createRng(seed);
  const total = poolSize(teams, squadSize, pool);
  const mean = pool === 'yildizlar' ? 79 : 71;
  const sd = pool === 'yildizlar' ? 5 : 7;
  const used = new Set<string>();
  const players: Player[] = [];
  const counts = POSITION_SHARE.map(([pos, share]) => [pos, Math.max(Math.round(total * share), pos === 'GK' ? teams * 2 : 0)] as [Position, number]);
  // Her takım hangi dizilişi seçerse seçsin her mevki grubunu doldurabilsin: grup başına en az takım × (en çok ihtiyaç + 1)
  const need = maxGroupNeeds();
  for (const g of ['DEF', 'MID', 'FWD'] as const) {
    const have = counts.filter(([pos]) => POSITION_GROUP[pos] === g).reduce((sum, [, c]) => sum + c, 0);
    const min = teams * (need[g] + 1);
    if (have < min) {
      const main = counts.find(([pos]) => pos === (g === 'DEF' ? 'CB' : g === 'MID' ? 'CM' : 'ST'))!;
      main[1] += min - have;
    }
  }
  let n = 0;
  for (const [pos, count] of counts) {
    for (let i = 0; i < count; i++) {
      const level = clamp(rng.normal(mean, sd), 55, 91);
      players.push(makePlayer(rng, `p${seed.toString(36)}-${n++}`, pos, level, used));
    }
  }
  return players;
}
