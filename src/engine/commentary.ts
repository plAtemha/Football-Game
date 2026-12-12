// Türkçe canlı maç anlatımı şablonları.
import type { Rng } from './rng';

type T = (a: string, b?: string, extra?: string) => string;

const lines: Record<string, T[]> = {
  ATTACK: [
    (a) => `${a} hücuma yön veriyor, ceza sahasında hareketlilik var.`,
    (a) => `${a} topla birlikte rakip yarı sahaya giriyor.`,
    (a) => `${a} hücumu organize ediyor, takım arkadaşları ileri koşuyor.`,
    (a) => `Takım ${a} ile son üçte bire yerleşti.`,
  ],
  COUNTER: [
    (a) => `Orta sahada topu kazanan takım hızlı bir hücuma çıkıyor! Top ${a}'da.`,
    (a) => `Kontra atak! ${a} boş alanı görüyor.`,
  ],
  DRIBBLE: [
    (a, b) => `${a} topu bacak arasından geçirdi, ${b} yerde kaldı!`,
    (a, b) => `${a} ani bir çalımla ${b}'i ters köşeye yatırdı.`,
    (a, b) => `${a}, ${b}'i çalımla geçti!`,
    (a, b) => `${a} sürüyor, ${b} bu adımlara yetişemedi.`,
  ],
  TACKLE: [
    (a, b) => `${a} kayarak müdahale etti ve topu ${b}'nin ayağından aldı.`,
    (a, b) => `${b} geçmeye çalıştı ama ${a} duvar gibi önünde durdu.`,
    (a, b) => `${a} zamanlamasıyla müdahale etti, ${b} topu kaybetti.`,
    (a, b) => `${a} sert ama temiz bir müdahaleyle topu ${b}'den aldı.`,
  ],
  INTERCEPTION: [
    (a) => `${a} pasın yolunu kesti, top artık onda.`,
    (a) => `${a} pas arasına girdi.`,
    (a) => `${a} pası okudu ve topu kaptı.`,
  ],
  PRESS_WIN: [(a, b) => `Pres işe yaradı! ${a}, ${b}'nin hatasını cezalandırdı ve topu kaptı.`],
  THROUGH_BALL: [
    (a, b) => `${a}'dan savunma arkasına harika bir ara pası, ${b} kaleye doğru!`,
    (a, b) => `${a} derinlemesine oynadı, ${b} savunmanın arkasında!`,
  ],
  OFFSIDE: [(a) => `${a} ofsayta yakalandı. Savunma çizgisi zamanlamayı iyi yaptı.`],
  CROSS: [
    (a, _b, side) => `${side} kanattan ${a} ortayı yapıyor...`,
    (a, _b, side) => `${a} ${side} kanattan ceza sahasına topu gönderdi.`,
  ],
  CLEARANCE: [
    (a) => `${a} tehlikeyi son anda uzaklaştırdı.`,
    (a) => `Orta savunma tarafından uzaklaştırıldı, ${a} kafayla tehlikeyi önledi.`,
    (a) => `${a} topu ceza sahasından uzaklaştırdı.`,
  ],
  SHOT_LONG: [(a) => `Uzak mesafeden şut! ${a} şansını denedi...`],
  SHOT: [(a) => `${a} şutunu çekti...`, (a) => `${a} ceza sahasında topla buluştu ve vurdu...`],
  HEADER: [(a) => `${a} kafayı vurdu...`],
  SHOT_BLOCKED: [(a) => `${a} şutu bloke etti!`, (a) => `${a} vücudunu siper etti, şut barajda kaldı.`],
  SHOT_OFF: [(a) => `${a}'nın şutu az farkla dışarıda.`, (a) => `${a} topu auta gönderdi.`],
  SAVE: [
    (a, b) => `${a} ${b}'nin şutunda gole izin vermedi, harika refleks!`,
    (a) => `${a} köşeye giden topu parmak uçlarıyla çeldi!`,
    (a, b) => `${a} topu kontrol etti, ${b} gol sevinci yaşayamadı.`,
    (a) => `Müthiş kurtarış! ${a} uzanıp topu çıkardı.`,
  ],
  GOAL: [
    (a) => `GOL! ${a} topu ağlara gönderdi!`,
    (a) => `GOOOL! ${a} kaleciye şans tanımadı!`,
    (a) => `GOL! ${a} soğukkanlı bir bitiricilikle skoru değiştirdi!`,
  ],
  CORNER: [(a) => `Korner. ${a} topun başında.`],
  WOODWORK: [
    (a) => `DİREK! ${a}'nın şutu direğe çarpıp oyun alanına döndü!`,
    (a) => `Üst direk! ${a} golü kıl payı kaçırdı.`,
  ],
  FOUL: [(a, b) => `${a}, ${b}'yi düşürdü. Faul.`],
  YELLOW: [(a) => `Sarı kart: ${a}.`],
  SECOND_YELLOW: [(a) => `İkinci sarıdan kırmızı kart! ${a} oyun dışında.`],
  RED: [(a) => `Direkt kırmızı kart! ${a} oyundan atıldı.`],
  FREE_KICK: [(a) => `Tehlikeli bölgeden serbest vuruş. ${a} topun başında.`],
  PENALTY: [(a) => `PENALTI! Hakem beyaz noktayı gösterdi. ${a} topun başında.`],
  PENALTY_MISS: [(a, b) => `${b} penaltıda ${a}'yı okudu ve kurtardı!`],
  BUILDUP: [
    (a) => `${a} sabırla pas arıyor, takım arkadaşları boşa çıkmaya çalışıyor.`,
    (a) => `${a} oyunu geriden kuruyor.`,
    (a) => `Orta sahada ${a} pas trafiğini yönetiyor.`,
  ],
};

export function say(rng: Rng, key: string, a: string, b?: string, extra?: string) {
  const options = lines[key];
  return rng.pick(options)(a, b, extra);
}
