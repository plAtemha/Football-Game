# Futbol Menajer: tek süreç (Next.js + Socket.IO)
FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
COPY prisma ./prisma
RUN npm ci
COPY . .
RUN npx prisma generate && npm run build
ENV NODE_ENV=production PORT=3000 TRUST_PROXY=1
EXPOSE 3000
# Tabloları oluşturur (varsa dokunmaz), sonra sunucuyu başlatır
CMD ["sh", "-c", "npx prisma db push --skip-generate && npm start"]
