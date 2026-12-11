'use client';
// Ana menü: Oda Oluştur / Davet Koduyla Katıl
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { emit, loadSession, saveSession } from '@/lib/socket';
import type { RoomView, SessionInfo } from '@/shared/types';

type Mode = 'menu' | 'create' | 'join';

export default function Home() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('menu');
  const [name, setName] = useState('');
  const [teamName, setTeamName] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastRoom, setLastRoom] = useState<string | null>(null);

  useEffect(() => {
    setName(localStorage.getItem('fm-name') ?? '');
    setTeamName(localStorage.getItem('fm-team') ?? '');
    const last = localStorage.getItem('fm-last-room');
    if (last && loadSession(last)) setLastRoom(last);
    const fromLink = new URLSearchParams(window.location.search).get('kod');
    if (fromLink) {
      setCode(fromLink.toUpperCase());
      setMode('join');
    }
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    localStorage.setItem('fm-name', name);
    localStorage.setItem('fm-team', teamName);
    const res =
      mode === 'create'
        ? await emit<{ session: SessionInfo; room: RoomView }>('room:create', { name, teamName })
        : await emit<{ session: SessionInfo; room: RoomView }>('room:join', { code, name, teamName });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    saveSession(res.data.session);
    router.push(`/oda/${res.data.session.roomCode}`);
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <motion.div initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} className="mb-10 text-center">
        <div className="mx-auto mb-4 grid h-20 w-20 place-items-center rounded-3xl bg-gradient-to-br from-pitch-500 to-pitch-700 text-4xl shadow-lg shadow-pitch-700/40">
          ⚽
        </div>
        <h1 className="title text-5xl text-white">
          Futbol <span className="text-gold-400">Menajer</span>
        </h1>
        <p className="mt-2 text-sm uppercase tracking-[0.3em] text-white/50">Arkadaş Ligi</p>
      </motion.div>

      <AnimatePresence mode="wait">
        {mode === 'menu' ? (
          <motion.div key="menu" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-3">
            {lastRoom && (
              <button className="btn-ghost w-full border-gold-400/40" onClick={() => router.push(`/oda/${lastRoom}`)}>
                ↩ Odaya geri dön ({lastRoom})
              </button>
            )}
            <button className="btn-gold w-full py-4 text-lg" onClick={() => setMode('create')}>
              Oda Oluştur
            </button>
            <button className="btn-ghost w-full py-4 text-lg" onClick={() => setMode('join')}>
              Davet Koduyla Katıl
            </button>
            <p className="pt-6 text-center text-xs text-white/40">2-8 kişi · Açık artırma · Lig · Canlı maç</p>
          </motion.div>
        ) : (
          <motion.form
            key="form"
            onSubmit={submit}
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            className="card space-y-4 p-6"
          >
            <h2 className="title text-2xl">{mode === 'create' ? 'Yeni Oda' : 'Odaya Katıl'}</h2>
            {mode === 'join' && (
              <div>
                <label className="label" htmlFor="code">Davet kodu</label>
                <input
                  id="code"
                  className="input text-center font-mono text-2xl tracking-[0.4em] uppercase"
                  maxLength={6}
                  placeholder="FTB729"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                  autoComplete="off"
                  required
                />
              </div>
            )}
            <div>
              <label className="label" htmlFor="name">Adın</label>
              <input id="name" className="input" maxLength={20} value={name} onChange={(e) => setName(e.target.value)} placeholder="Alp" required />
            </div>
            <div>
              <label className="label" htmlFor="team">Takım adın</label>
              <input id="team" className="input" maxLength={20} value={teamName} onChange={(e) => setTeamName(e.target.value)} placeholder="Alp FK" required />
            </div>
            {error && <p className="rounded-lg bg-red-500/15 px-3 py-2 text-sm text-red-300">{error}</p>}
            <div className="flex gap-3 pt-2">
              <button type="button" className="btn-ghost flex-1" onClick={() => { setMode('menu'); setError(null); }}>
                Geri
              </button>
              <button type="submit" className="btn-gold flex-[2]" disabled={busy || (mode === 'join' && code.length !== 6)}>
                {busy ? 'Bekleyin…' : mode === 'create' ? 'Odayı Kur' : 'Katıl'}
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>
    </main>
  );
}
