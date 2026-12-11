'use client';
import { AnimatePresence, motion } from 'framer-motion';
import type { ConnState } from '@/lib/socket';

export function ConnectionBanner({ state }: { state: ConnState }) {
  return (
    <AnimatePresence>
      {state === 'offline' && (
        <motion.div
          initial={{ y: -40 }}
          animate={{ y: 0 }}
          exit={{ y: -40 }}
          className="fixed inset-x-0 top-0 z-50 bg-flame-500 py-2 text-center text-sm font-semibold text-night-950"
        >
          Bağlantı koptu, yeniden bağlanılıyor… Oyunun kaldığı yerden devam edecek.
        </motion.div>
      )}
    </AnimatePresence>
  );
}
