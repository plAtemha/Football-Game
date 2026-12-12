'use client';
// Lobi ekranı: oyuncular, bağlantı ve hazır durumu, davet kodu, oda ayarları, başlat.
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { clearSession, emit } from '@/lib/socket';
import { formatMoney, MILLION, MIN_PLAYERS_TO_START } from '@/shared/settings';
import type { RoomSettings, RoomView } from '@/shared/types';

export function Lobby({ room, meId }: { room: RoomView; meId: string }) {
  const router = useRouter();
  const me = room.members.find((m) => m.id === meId);
  const isHost = room.hostId === meId;
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);

  const run = async (event: string, payload?: unknown) => {
    setError(null);
    const res = await emit(event, payload);
    if (!res.ok) setError(res.error);
    return res.ok;
  };

  const copy = async (what: 'code' | 'link') => {
    const text = what === 'code' ? room.code : `${window.location.origin}/?kod=${room.code}`;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Eski tarayıcılar için yedek yöntem
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(what);
    setTimeout(() => setCopied(null), 1500);
  };

  const notReady = room.members.filter((m) => !m.isReady);
  const canStart = room.members.length >= MIN_PLAYERS_TO_START && notReady.length === 0;
  const startHint =
    room.members.length < MIN_PLAYERS_TO_START
      ? `En az ${MIN_PLAYERS_TO_START} oyuncu gerekli`
      : notReady.length > 0
        ? `Beklenen: ${notReady.map((m) => m.name).join(', ')}`
        : 'Herkes hazır!';

  return (
    <main className="mx-auto max-w-5xl px-4 pb-32 pt-6 sm:px-6">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.3em] text-white/40">Lobi · Sezon {room.seasonNumber}</p>
          <h1 className="title text-4xl">Takımlar Toplanıyor</h1>
        </div>
        <div className="card flex items-center gap-3 px-4 py-3">
          <div>
            <p className="label !mb-0">Davet kodu</p>
            <p className="font-mono text-3xl font-bold tracking-[0.25em] text-gold-400">{room.code}</p>
          </div>
          <div className="flex flex-col gap-1">
            <button className="btn-ghost !px-3 !py-1.5 text-xs" onClick={() => copy('code')}>
              {copied === 'code' ? '✓ Kopyalandı' : 'Kodu kopyala'}
            </button>
            <button className="btn-ghost !px-3 !py-1.5 text-xs" onClick={() => copy('link')}>
              {copied === 'link' ? '✓ Kopyalandı' : 'Linki kopyala'}
            </button>
          </div>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <section className="card p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="title text-xl">Oyuncular</h2>
            <span className="text-sm text-white/50">
              {room.members.length} / {room.settings.maxPlayers}
            </span>
          </div>
          <ul className="space-y-2">
            <AnimatePresence initial={false}>
              {room.members.map((m) => (
                <motion.li
                  key={m.id}
                  layout
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 10 }}
                  className={`flex items-center gap-3 rounded-xl border px-3 py-3 ${
                    m.id === meId ? 'border-gold-400/40 bg-gold-400/5' : 'border-white/5 bg-night-900/60'
                  }`}
                >
                  <span
                    title={m.connected ? 'Bağlı' : 'Bağlantı koptu'}
                    className={`h-2.5 w-2.5 shrink-0 rounded-full ${m.connected ? 'bg-pitch-500 shadow-[0_0_8px] shadow-pitch-500' : 'bg-red-500'}`}
                  />
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-night-700 title text-lg">
                    {m.teamName.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">
                      {m.teamName} {m.isHost && <span title="Lig yöneticisi">👑</span>}
                      {m.isBot && <span className="ml-1 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-white/60">🤖 BİLGİSAYAR</span>}
                    </p>
                    <p className="truncate text-xs text-white/50">
                      {m.name}
                      {m.id === meId && ' (sen)'}
                      {!m.connected && !m.isBot && ' · bağlantı koptu'}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-bold ${
                      m.isReady ? 'bg-pitch-500/20 text-pitch-500' : 'bg-white/5 text-white/40'
                    }`}
                  >
                    {m.isReady ? 'HAZIR' : 'HAZIR DEĞİL'}
                  </span>
                  {isHost && m.id !== meId && (
                    <button
                      className="text-xs text-white/30 hover:text-red-400"
                      title="Odadan çıkar"
                      onClick={() => run('lobby:kick', { memberId: m.id })}
                    >
                      ✕
                    </button>
                  )}
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
          {isHost && room.members.length < room.settings.maxPlayers && (
            <button className="btn-ghost mt-3 w-full !py-2 text-sm" onClick={() => run('lobby:addBot', null)}>
              🤖 Bilgisayar rakip ekle
            </button>
          )}
        </section>

        <SettingsPanel settings={room.settings} editable={isHost} onChange={(patch) => run('lobby:settings', patch)} />
      </div>

      {error && <p className="mt-4 rounded-lg bg-red-500/15 px-3 py-2 text-sm text-red-300">{error}</p>}

      <footer className="fixed inset-x-0 bottom-0 border-t border-white/10 bg-night-950/90 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3">
          <button
            className="btn-ghost !px-3 text-sm"
            onClick={async () => {
              if (await run('lobby:leave')) {
                clearSession(room.code);
                router.push('/');
              }
            }}
          >
            Ayrıl
          </button>
          <p className="flex-1 text-sm text-white/60">{startHint}</p>
          {isHost ? (
            <button className="btn-gold" disabled={!canStart} onClick={() => run('lobby:start')}>
              Oyunu Başlat
            </button>
          ) : (
            <button
              className={me?.isReady ? 'btn-ghost' : 'btn-gold'}
              onClick={() => run('lobby:ready', { ready: !me?.isReady })}
            >
              {me?.isReady ? 'Hazır değilim' : 'Hazırım'}
            </button>
          )}
        </div>
      </footer>
    </main>
  );
}

function SettingsPanel({
  settings,
  editable,
  onChange,
}: {
  settings: RoomSettings;
  editable: boolean;
  onChange: (patch: Partial<RoomSettings>) => void;
}) {
  const num = (key: keyof RoomSettings, label: string, options: { value: number; text: string }[]) => (
    <Row label={label}>
      <select
        disabled={!editable}
        className="input !py-2"
        value={settings[key] as number}
        onChange={(e) => onChange({ [key]: Number(e.target.value) })}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.text}
          </option>
        ))}
      </select>
    </Row>
  );
  const opts = (values: number[], fmt: (v: number) => string) => values.map((v) => ({ value: v, text: fmt(v) }));

  return (
    <section className="card p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="title text-xl">Oda Ayarları</h2>
        {!editable && <span className="text-xs text-white/40">Yalnızca yönetici değiştirebilir</span>}
      </div>
      <div className="space-y-3">
        {num('maxPlayers', 'Maksimum oyuncu', opts([2, 3, 4, 5, 6, 7, 8], (v) => `${v} kişi`))}
        {num('startingBudget', 'Başlangıç bütçesi', opts([50, 75, 100, 150, 200, 300].map((x) => x * MILLION), formatMoney))}
        {num('auctionSeconds', 'Açık artırma süresi', opts([10, 15, 20, 30, 45], (v) => `${v} saniye`))}
        {num('minIncrement', 'Minimum teklif artışı', opts([250_000, 500_000, MILLION, 2 * MILLION], formatMoney))}
        {num('matchMinutes', 'Maç süresi', opts([4, 5, 6, 7, 8, 10], (v) => `${v} dakika`))}
        {num('squadSize', 'Kadro büyüklüğü', opts([11, 14, 16, 18, 20, 22], (v) => (v === 11 ? '11 oyuncu (sadece ilk 11)' : `${v} oyuncu (11 + ${v - 11} yedek)`)))}
        <Row label="Futbolcu havuzu">
          <select
            disabled={!editable}
            className="input !py-2"
            value={settings.playerPool}
            onChange={(e) => onChange({ playerPool: e.target.value as RoomSettings['playerPool'] })}
          >
            <option value="standart">Standart</option>
            <option value="genis">Geniş (daha çok seçenek)</option>
            <option value="yildizlar">Yıldızlar (yüksek reyting)</option>
          </select>
        </Row>
        <Row label="Lig fikstürü">
          <select
            disabled={!editable}
            className="input !py-2"
            value={settings.fixtureSystem}
            onChange={(e) => onChange({ fixtureSystem: e.target.value as RoomSettings['fixtureSystem'] })}
          >
            <option value="cift">Çift devre (iç saha + deplasman)</option>
            <option value="tek">Tek devre</option>
          </select>
        </Row>
        <Row label="Transfer rekabeti">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-night-900 p-1">
            {[true, false].map((v) => (
              <button
                key={String(v)}
                disabled={!editable}
                onClick={() => onChange({ transfersEnabled: v })}
                className={`rounded-lg py-2 text-sm font-semibold transition ${
                  settings.transfersEnabled === v ? 'bg-gold-400 text-night-950' : 'text-white/50'
                }`}
              >
                {v ? 'Açık' : 'Kapalı'}
              </button>
            ))}
          </div>
        </Row>
      </div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[1fr_1.2fr] items-center gap-3">
      <span className="text-sm text-white/70">{label}</span>
      {children}
    </div>
  );
}
