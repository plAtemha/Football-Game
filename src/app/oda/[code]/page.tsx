'use client';
// Oda sayfası: odanın aşamasına göre lobi, açık artırma, lig veya sezon sonu ekranını gösterir.
import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRoom } from '@/lib/socket';
import { Lobby } from '@/components/Lobby';
import { ConnectionBanner } from '@/components/ConnectionBanner';
import { AuctionScreen } from '@/components/AuctionScreen';
import { SeasonEndScreen } from '@/components/SeasonScreens';
import { LeagueShell } from '@/components/LeagueShell';
import { usePlayers } from '@/lib/usePlayers';

export default function RoomPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const { room, session, conn, fatal, kicked } = useRoom(code.toUpperCase());
  const inGame = !!room && room.phase !== 'LOBBY';
  const [browse, setBrowse] = useState(false);
  const phase = room?.phase;
  useEffect(() => {
    if (phase !== 'SEASON_END') setBrowse(false);
  }, [phase]);
  const players = usePlayers(`${room?.seasonNumber}-${inGame}`, inGame);

  if (kicked) return <Message title="Odadan çıkarıldın" text="Oda yöneticisi seni odadan çıkardı." />;
  if (fatal === 'no-session')
    return (
      <Message
        title="Bu odaya henüz katılmadın"
        text="Davet koduyla katılmak için ana menüye dön."
        href={`/?kod=${code.toUpperCase()}`}
        cta="Davet koduyla katıl"
      />
    );
  if (fatal) return <Message title="Odaya bağlanılamadı" text={fatal} />;
  if (!room || !session)
    return (
      <div className="grid min-h-dvh place-items-center text-white/60">
        <div className="animate-pulse title text-2xl">Odaya bağlanılıyor…</div>
      </div>
    );

  return (
    <>
      <ConnectionBanner state={conn} />
      {room.phase === 'LOBBY' ? (
        <Lobby room={room} meId={session.memberId} />
      ) : !players ? (
        <div className="grid min-h-dvh place-items-center text-white/60">Futbolcular yükleniyor…</div>
      ) : room.phase === 'AUCTION' ? (
        <AuctionScreen room={room} meId={session.memberId} players={players} />
      ) : room.phase === 'SEASON_END' && !browse ? (
        <SeasonEndScreen room={room} meId={session.memberId} onBrowse={() => setBrowse(true)} />
      ) : (
        <LeagueShell
          room={room}
          meId={session.memberId}
          players={players}
          onCeremony={room.phase === 'SEASON_END' ? () => setBrowse(false) : undefined}
        />
      )}
    </>
  );
}

function Message({ title, text, href = '/', cta = 'Ana menü' }: { title: string; text: string; href?: string; cta?: string }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="title text-3xl text-gold-400">{title}</h1>
      <p className="text-white/70">{text}</p>
      <Link href={href} className="btn-gold">
        {cta}
      </Link>
    </main>
  );
}
