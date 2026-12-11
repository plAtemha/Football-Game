'use client';
// Fikstür, Lig Tablosu ve Transfer Merkezi ekranları.
import { useState } from 'react';
import { emit } from '@/lib/socket';
import type { Player } from '@/shared/football';
import { formatMoney } from '@/shared/settings';
import type { RoomView, TransferOffer } from '@/shared/types';
import { PlayerRow } from './PlayerCard';

const teamName = (room: RoomView, id: string) => room.members.find((m) => m.id === id)?.teamName ?? '?';

export function FixturesScreen({ room, meId, onOpenMatch }: { room: RoomView; meId: string; onOpenMatch?: (fixtureId: string) => void }) {
  const rounds = [...new Set(room.fixtures.map((f) => f.round))].sort((a, b) => a - b);
  const bye = (round: number) => {
    const playing = new Set(room.fixtures.filter((f) => f.round === round).flatMap((f) => [f.homeId, f.awayId]));
    return room.members.filter((m) => !playing.has(m.id));
  };
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {rounds.map((r) => (
        <div key={r} className={`card p-4 ${r === room.currentRound ? 'border-gold-400/50' : ''}`}>
          <div className="mb-2 flex items-center justify-between">
            <p className="title text-lg">{r}. Hafta</p>
            {r === room.currentRound && <span className="rounded-full bg-gold-400 px-2 py-0.5 text-xs font-bold text-night-950">SIRADAKİ</span>}
          </div>
          <ul className="space-y-1.5">
            {room.fixtures
              .filter((f) => f.round === r)
              .map((f) => {
                const mine = f.homeId === meId || f.awayId === meId;
                return (
                  <li key={f.id}>
                    <button
                      onClick={() => onOpenMatch?.(f.id)}
                      className={`grid w-full grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-lg px-2 py-2 text-sm ${mine ? 'bg-gold-400/10' : 'bg-night-900/60'}`}
                    >
                      <span className="truncate text-right">{teamName(room, f.homeId)}</span>
                      <span
                        className={`min-w-14 rounded-md px-2 py-0.5 text-center font-bold tabular-nums ${
                          f.status === 'LIVE' ? 'animate-pulse bg-red-500 text-white' : f.status === 'PLAYED' ? 'bg-white/10' : 'text-white/40'
                        }`}
                      >
                        {f.status === 'SCHEDULED' ? 'vs' : `${f.homeGoals ?? 0} - ${f.awayGoals ?? 0}`}
                      </span>
                      <span className="truncate">{teamName(room, f.awayId)}</span>
                    </button>
                  </li>
                );
              })}
          </ul>
          {bye(r).length > 0 && <p className="mt-2 text-xs text-white/40">Bay: {bye(r).map((m) => m.teamName).join(', ')}</p>}
        </div>
      ))}
    </div>
  );
}

export function TableScreen({ room, meId }: { room: RoomView; meId: string }) {
  return (
    <div className="card overflow-x-auto p-2 sm:p-4">
      <table className="w-full min-w-[560px] text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wider text-white/40">
            <th className="p-2">#</th>
            <th className="p-2">Takım</th>
            {['O', 'G', 'B', 'M', 'AG', 'YG', 'AV', 'P'].map((h) => (
              <th key={h} className="p-2 text-center">{h}</th>
            ))}
            <th className="p-2">Form</th>
          </tr>
        </thead>
        <tbody>
          {room.standings.map((r, i) => (
            <tr key={r.memberId} className={`border-t border-white/5 ${r.memberId === meId ? 'bg-gold-400/10' : ''}`}>
              <td className="p-2">
                <span className={`grid h-6 w-6 place-items-center rounded-md text-xs font-bold ${i === 0 ? 'bg-gold-400 text-night-950' : 'bg-white/5'}`}>{i + 1}</span>
              </td>
              <td className="p-2 font-semibold">{teamName(room, r.memberId)}</td>
              {[r.played, r.won, r.drawn, r.lost, r.goalsFor, r.goalsAgainst].map((v, k) => (
                <td key={k} className="p-2 text-center tabular-nums text-white/80">{v}</td>
              ))}
              <td className="p-2 text-center tabular-nums">{r.goalDiff > 0 ? `+${r.goalDiff}` : r.goalDiff}</td>
              <td className="p-2 text-center title text-lg text-gold-400">{r.points}</td>
              <td className="p-2">
                <div className="flex gap-1">
                  {r.form.map((f, k) => (
                    <span key={k} className={`grid h-5 w-5 place-items-center rounded text-[10px] font-bold ${f === 'G' ? 'bg-pitch-500' : f === 'B' ? 'bg-slate-500' : 'bg-red-500'}`}>{f}</span>
                  ))}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 px-2 text-xs text-white/40">O: oynanan · G: galibiyet · B: beraberlik · M: mağlubiyet · AG/YG: atılan/yenilen gol · AV: averaj · P: puan. Eşitlikte averaj, atılan gol ve ikili averaj.</p>
    </div>
  );
}

export function TransferScreen({ room, meId, players }: { room: RoomView; meId: string; players: Map<string, Player> }) {
  const others = room.members.filter((m) => m.id !== meId);
  const [toId, setToId] = useState(others[0]?.id ?? '');
  const [want, setWant] = useState<string[]>([]);
  const [give, setGive] = useState<string[]>([]);
  const [money, setMoney] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const isHost = room.hostId === meId;
  const me = room.members.find((m) => m.id === meId)!;
  const live = room.fixtures.some((f) => f.status === 'LIVE');

  const toggle = (list: string[], set: (v: string[]) => void, id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const result = async (p: Promise<{ ok: boolean; error?: string }>, okText: string) => {
    const r = (await p) as { ok: boolean; error?: string };
    setMsg(r.ok ? { ok: true, text: okText } : { ok: false, text: r.error! });
    setTimeout(() => setMsg(null), 3000);
    return r.ok;
  };

  const send = async () => {
    const ok = await result(
      emit('transfer:offer', { toId, offeredPlayerIds: give, requestedPlayerIds: want, money: Math.round(Number(money.replace(',', '.') || 0) * 10) * 100_000 }),
      'Teklif gönderildi',
    );
    if (ok) {
      setWant([]);
      setGive([]);
      setMoney('');
    }
  };

  const names = (ids: string[]) => ids.map((id) => players.get(id)?.name ?? '?').join(', ');
  const describe = (t: TransferOffer) => (
    <>
      <b>{teamName(room, t.fromId)}</b> → <b>{teamName(room, t.toId)}</b>:{' '}
      {t.requestedPlayerIds.length > 0 && <>istenen <span className="text-gold-400">{names(t.requestedPlayerIds)}</span>; </>}
      {t.offeredPlayerIds.length > 0 && <>verilen <span className="text-gold-400">{names(t.offeredPlayerIds)}</span>; </>}
      {t.money > 0 && <>para {formatMoney(t.money)}</>}
    </>
  );
  const pending = room.transfers.filter((t) => t.status === 'PENDING');
  const incoming = pending.filter((t) => t.toId === meId);
  const outgoing = pending.filter((t) => t.fromId === meId);
  const history = room.transfers.filter((t) => t.status !== 'PENDING').slice().reverse();
  const STATUS: Record<string, string> = { ACCEPTED: 'Tamamlandı', REJECTED: 'Reddedildi', CANCELLED: 'Geri çekildi', EXPIRED: 'Geçersiz' };

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-3 p-4">
        <span className={`h-3 w-3 rounded-full ${room.transferWindowOpen && !live ? 'bg-pitch-500' : 'bg-red-500'}`} />
        <p className="flex-1 text-sm">
          Transfer penceresi <b>{room.transferWindowOpen ? 'açık' : 'kapalı'}</b>
          {live && ' · maç oynanırken transfer yapılamaz'} · Bütçen <b className="text-gold-400">{formatMoney(me.budget)}</b>
        </p>
        {isHost && (
          <button className="btn-ghost !py-2 text-sm" onClick={() => result(emit('transfer:window', { open: !room.transferWindowOpen }), 'Güncellendi')}>
            Pencereyi {room.transferWindowOpen ? 'kapat' : 'aç'}
          </button>
        )}
      </div>
      {msg && <p className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-pitch-500/20 text-pitch-500' : 'bg-red-500/15 text-red-300'}`}>{msg.text}</p>}

      {incoming.length > 0 && (
        <div className="card border-gold-400/40 p-4">
          <h2 className="title mb-2 text-lg">Sana gelen teklifler</h2>
          {incoming.map((t) => (
            <div key={t.id} className="flex flex-wrap items-center gap-2 border-t border-white/5 py-2 text-sm">
              <p className="flex-1">{describe(t)}</p>
              <button className="btn-gold !py-1.5 text-sm" onClick={() => result(emit('transfer:respond', { offerId: t.id, accept: true }), 'Transfer tamamlandı')}>Kabul</button>
              <button className="btn-ghost !py-1.5 text-sm" onClick={() => result(emit('transfer:respond', { offerId: t.id, accept: false }), 'Reddedildi')}>Reddet</button>
            </div>
          ))}
        </div>
      )}

      <div className="card p-4">
        <h2 className="title mb-3 text-lg">Yeni teklif</h2>
        <select className="input mb-3 !py-2" value={toId} onChange={(e) => { setToId(e.target.value); setWant([]); }}>
          {others.map((m) => (
            <option key={m.id} value={m.id}>{m.teamName}</option>
          ))}
        </select>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <p className="label">İstediğin futbolcular ({teamName(room, toId)})</p>
            <div className="max-h-72 space-y-1 overflow-y-auto">
              {(room.squads[toId] ?? []).map((e) => {
                const p = players.get(e.playerId);
                return p ? <PlayerRow key={p.id} player={p} active={want.includes(p.id)} onClick={() => toggle(want, setWant, p.id)} /> : null;
              })}
            </div>
          </div>
          <div>
            <p className="label">Karşılığında verdiğin futbolcular</p>
            <div className="max-h-72 space-y-1 overflow-y-auto">
              {(room.squads[meId] ?? []).map((e) => {
                const p = players.get(e.playerId);
                return p ? <PlayerRow key={p.id} player={p} active={give.includes(p.id)} onClick={() => toggle(give, setGive, p.id)} /> : null;
              })}
            </div>
          </div>
        </div>
        <div className="mt-3 flex gap-2">
          <input className="input !py-2" inputMode="decimal" placeholder="Ödeyeceğin para (milyon €, isteğe bağlı)" value={money} onChange={(e) => setMoney(e.target.value)} />
          <button className="btn-gold !py-2" disabled={!toId || want.length + give.length === 0} onClick={send}>Gönder</button>
        </div>
      </div>

      {outgoing.length > 0 && (
        <div className="card p-4">
          <h2 className="title mb-2 text-lg">Gönderdiğin teklifler</h2>
          {outgoing.map((t) => (
            <div key={t.id} className="flex items-center gap-2 border-t border-white/5 py-2 text-sm">
              <p className="flex-1">{describe(t)}</p>
              <button className="btn-ghost !py-1.5 text-sm" onClick={() => result(emit('transfer:cancel', { offerId: t.id }), 'Geri çekildi')}>Geri çek</button>
            </div>
          ))}
        </div>
      )}

      <div className="card p-4">
        <h2 className="title mb-2 text-lg">Transfer geçmişi</h2>
        {history.length === 0 && <p className="text-sm text-white/40">Henüz transfer yok.</p>}
        {history.map((t) => (
          <div key={t.id} className="flex items-center gap-2 border-t border-white/5 py-2 text-sm">
            <p className="flex-1">{describe(t)}</p>
            <span className={`text-xs ${t.status === 'ACCEPTED' ? 'text-pitch-500' : 'text-white/40'}`}>{STATUS[t.status]}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
