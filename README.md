# ⚽ Futbol Menajer – Arkadaş Ligi

Arkadaşlarınla tarayıcıdan (telefon veya bilgisayar) oynanan, gerçek zamanlı futbol menajerliği ve açık artırma oyunu.

## Gerekenler

- [Node.js 20 veya üstü](https://nodejs.org) (LTS sürümünü indir)
- PostgreSQL veritabanı (iki seçenek, aşağıda). Veritabanı olmadan da çalışır ama sunucu kapanınca odalar silinir.

## İlk kurulum (bir kere)

```bash
cd futbol-menajer
npm install
cp .env.example .env
```

### Veritabanı seçeneği A: Docker ile (bilgisayarında Docker varsa)

```bash
docker compose up -d
npm run db:push
```

### Veritabanı seçeneği B: Ücretsiz bulut veritabanı (Neon)

1. https://neon.tech adresinde ücretsiz hesap aç, bir proje oluştur.
2. Verdiği bağlantı adresini (`postgresql://...`) `.env` dosyasındaki `DATABASE_URL=` satırına yapıştır.
3. `npm run db:push`

### Veritabanısız deneme

`.env` dosyasındaki `DATABASE_URL` satırını sil. Oyun bellekte çalışır.

## Oyunu çalıştırmak

```bash
npm run dev
```

Tarayıcıda http://localhost:3000 adresini aç.

Aynı Wi-Fi'deki telefonlardan bağlanmak için bilgisayarının yerel IP adresini kullan (ör. `http://192.168.1.25:3000`).
Mac'te IP'yi `ipconfig getifaddr en0`, Windows'ta `ipconfig` komutuyla öğrenebilirsin.

## Testler

```bash
npm test
```

## Klasörler

| Klasör | İçerik |
| --- | --- |
| `server.ts` | Next.js + Socket.IO'yu aynı portta başlatır |
| `src/app` | Ekranlar (ana menü, oda) |
| `src/components` | Lobi ve diğer arayüz parçaları |
| `src/server` | Sunucu: oda kuralları, socket olayları, veritabanı |
| `src/engine` | Maç simülasyon motoru |
| `src/shared` | İstemci ve sunucunun ortak tipleri ve doğrulama şemaları |
| `tests` | Otomatik testler |

## Arkadaşlarla internetten oynamak (yayına alma)

Oyun WebSocket kullanır ve açık artırma/maç durumu sunucu belleğinde tutulur. Bu yüzden **tek bir sürekli çalışan sunucu** gerekir. Vercel gibi "serverless" servisler uygun DEĞİLDİR.

Önerilen en kolay yol: **Railway** (veya Render / Fly.io) + ücretsiz **Neon** PostgreSQL.

1. Kodu GitHub'a yükle (ya da Railway'e zip/CLI ile ver).
2. Neon'da (neon.tech) bir veritabanı aç, bağlantı adresini kopyala (`postgresql://...?sslmode=require`).
3. Railway'de "New Project → Deploy from GitHub" seç; depodaki `Dockerfile` otomatik kullanılır.
4. Ortam değişkenleri:
   - `DATABASE_URL` = Neon bağlantı adresi
   - `TRUST_PROXY` = `1` (Dockerfile'da zaten var)
   - `ALLOWED_ORIGINS` = `https://senin-adresin.up.railway.app` (isteğe bağlı, başka sitelerden bağlantıyı engeller)
5. Railway "Generate Domain" ile adres verir; bu adresi arkadaşlarına gönder, oda kodunu paylaş.

Sunucu yeniden başlarsa odalar veritabanından geri yüklenir; yarım kalan maç sıfırdan oynanmak üzere sıraya döner.

### İsteğe bağlı güvenlik ayarları (ortam değişkenleri)
| Değişken | Varsayılan | Anlamı |
|---|---|---|
| `LIMIT_ROOMS_PER_HOUR` | 12 | Bir adresten saatte açılabilecek oda |
| `LIMIT_FAILURES` | 20 | 10 dakikada başarısız oda kodu/oturum denemesi |
| `LIMIT_SOCKETS_PER_IP` | 40 | Bir adresten eş zamanlı bağlantı |
| `MAX_ROOMS` | 500 | Sunucudaki toplam oda |
| `IDLE_ROOM_DAYS` | 14 | Kimsenin girmediği odanın silinme süresi |

## Güvenlik özeti
- Skor, bütçe, teklif ve taktik kararlarının hepsi sunucuda doğrulanır; istemci yalnızca istek gönderir.
- Her olay Zod şemasıyla doğrulanır, bağlantı başına hız sınırı vardır, yönetici işlemleri sunucuda kontrol edilir.
- Oturum belirteci veritabanında yalnızca SHA-256 özeti olarak saklanır.
- Oda kodu tahmini ve toplu oda açma adres başına sınırlanır; güvenlik başlıkları (nosniff, frame deny) açıktır.
