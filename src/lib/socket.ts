'use client';
// İstemci tarafı bağlantı: tek bir Socket.IO bağlantısı, otomatik yeniden bağlanma ve oturum devamı.
import { io, type Socket } from 'socket.io-client';
import { useEffect, useState } from 'react';
import type { Ack, RoomView, SessionInfo } from '@/shared/types';

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) {
    socket = io({ transports: ['websocket', 'polling'], reconnectionDelayMax: 3000 });
  }
  return socket;
}

const KEY = (code: string) => `fm-session-${code.toUpperCase()}`;

export function saveSession(s: SessionInfo) {
  localStorage.setItem(KEY(s.roomCode), JSON.stringify(s));
  localStorage.setItem('fm-last-room', s.roomCode);
}

export function loadSession(code: string): SessionInfo | null {
  try {
    const raw = localStorage.getItem(KEY(code));
    return raw ? (JSON.parse(raw) as SessionInfo) : null;
  } catch {
    return null;
  }
}

export function clearSession(code: string) {
  localStorage.removeItem(KEY(code));
  if (localStorage.getItem('fm-last-room') === code.toUpperCase()) localStorage.removeItem('fm-last-room');
}

export function emit<T = undefined>(event: string, payload?: unknown): Promise<Ack<T>> {
  return new Promise((resolve) => {
    const s = getSocket();
    const timer = setTimeout(() => resolve({ ok: false, error: 'Sunucu yanıt vermedi, bağlantını kontrol et' }), 8000);
    s.emit(event, payload, (res: Ack<T>) => {
      clearTimeout(timer);
      resolve(res);
    });
  });
}

export type ConnState = 'connecting' | 'online' | 'offline';

/** Odaya bağlanır, kopunca otomatik olarak oturumu sürdürür ve güncel oda durumunu döndürür */
export function useRoom(code: string) {
  const [room, setRoom] = useState<RoomView | null>(null);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [conn, setConn] = useState<ConnState>('connecting');
  const [fatal, setFatal] = useState<string | null>(null);
  const [kicked, setKicked] = useState(false);

  useEffect(() => {
    const s = getSocket();
    const sess = loadSession(code);
    setSession(sess);
    if (!sess) {
      setFatal('no-session');
      return;
    }

    const resume = async () => {
      setConn('online');
      const res = await emit<{ room: RoomView }>('session:resume', {
        code: sess.roomCode,
        memberId: sess.memberId,
        token: sess.token,
      });
      if (res.ok) setRoom(res.data.room);
      else {
        setFatal(res.error);
        clearSession(code);
      }
    };
    const onState = (v: RoomView) => setRoom(v);
    const onDisconnect = () => setConn('offline');
    const onKicked = () => {
      setKicked(true);
      clearSession(code);
    };

    s.on('connect', resume);
    s.on('disconnect', onDisconnect);
    s.on('room:state', onState);
    s.on('room:kicked', onKicked);
    if (s.connected) void resume();

    return () => {
      s.off('connect', resume);
      s.off('disconnect', onDisconnect);
      s.off('room:state', onState);
      s.off('room:kicked', onKicked);
    };
  }, [code]);

  return { room, session, conn, fatal, kicked };
}
