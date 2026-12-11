import { randomInt } from 'node:crypto';

// Karışabilecek karakterler (I, O, 0, 1) kullanılmaz.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';

/** FTB729 biçiminde 6 karakterli davet kodu: 3 harf + 3 rakam */
export function generateRoomCode(isTaken: (code: string) => boolean): string {
  for (let attempt = 0; attempt < 1000; attempt++) {
    let code = '';
    for (let i = 0; i < 3; i++) code += LETTERS[randomInt(LETTERS.length)];
    for (let i = 0; i < 3; i++) code += DIGITS[randomInt(DIGITS.length)];
    if (!isTaken(code)) return code;
  }
  throw new Error('Boş davet kodu bulunamadı');
}
