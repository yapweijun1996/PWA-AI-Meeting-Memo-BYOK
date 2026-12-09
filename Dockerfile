# memo.pomelostem.com: build the PWA at base path "/" and serve it on Cloud Run.
FROM node:22-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
# Each build gets a new id so the service worker offers the update.
ARG BUILD_ID
ENV VITE_BASE_PATH=/ VITE_POMELO_SIGNIN=1
RUN VITE_BUILD_ID="${BUILD_ID:-cloud-run-$(date -u +%Y%m%d%H%M%S)}" npm run build \
 && node scripts/check-artifact.mjs

FROM node:22-slim
WORKDIR /app
COPY hosting/server.mjs /app/server.mjs
COPY --from=build /src/dist /app/public
RUN chmod -R a+rX,go-w /app
ENV NODE_ENV=production PORT=8080 PUBLIC_DIR=/app/public
USER node
EXPOSE 8080
CMD ["node", "/app/server.mjs"]
