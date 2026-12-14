# syntax=docker/dockerfile:1
#
# Rocketlane mock: one container serves the API, /app UI API, /__admin and the built SPA.
#
# BUILD CONTEXT REQUIREMENT: reference/rocketlane-openapi.json must exist in the build context.
# It is gitignored (not in the public repo), so copy it into ./reference/ before `docker build`.
# The server reads it at boot; override the location with OPENAPI_PATH.
#
#   docker build -t rocketlane-mock .
#   docker run -p 4000:4000 -v rl-data:/data rocketlane-mock

FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN npm ci --ignore-scripts

FROM deps AS build
COPY tsconfig.base.json ./
COPY packages packages
COPY apps apps
# Type-check everything and build the SPA into apps/web/dist.
RUN npm run build

FROM node:22-slim AS run
WORKDIR /app
ENV NODE_ENV=production \
    PORT=4000 \
    HOST=0.0.0.0 \
    DATABASE_URL=file:/data/rocketlane.db \
    OPENAPI_PATH=/app/reference/rocketlane-openapi.json
# The server and the shared package run from TypeScript source through tsx (a runtime dependency),
# so the runtime image carries the workspace sources plus the built SPA.
COPY --from=deps /app/node_modules node_modules
COPY package.json ./
COPY packages packages
COPY apps/server apps/server
COPY --from=build /app/apps/web/dist apps/web/dist
COPY reference/rocketlane-openapi.json reference/rocketlane-openapi.json
VOLUME /data
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://localhost:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["npm", "start", "-w", "apps/server"]
