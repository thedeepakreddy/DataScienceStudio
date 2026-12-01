FROM node:22-slim AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build
# Rough places for the owner dashboard (DB-IP Lite, CC BY 4.0). Optional: the build goes on without it.
RUN node scripts/fetch_geo.mjs /app/geo/dbip-city-lite.mmdb

FROM node:22-slim AS runtime

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/geo ./geo

EXPOSE 3000

CMD ["node", "dist/server.cjs"]
