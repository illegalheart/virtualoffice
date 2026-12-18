FROM python:3.13-slim AS bundle
WORKDIR /app
COPY workers/ workers/
COPY team/ team/
RUN python workers/build.py --node

FROM node:22-bookworm-slim AS runtime
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-fund --no-audit && mkdir /data && chown node:node /data
COPY --from=bundle /app/workers/dist/office.mjs /app/workers/dist/office.mjs
COPY --from=bundle /app/workers/art/ /app/workers/art/
COPY server/server.cjs server/mail-agent.mjs ./
ENV HOST=0.0.0.0 PORT=5186 DATA_DIR=/data
USER node
EXPOSE 5186
HEALTHCHECK --interval=30s --timeout=5s CMD ["node","-e","fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node","server.cjs"]

FROM runtime AS check
COPY server/test.mjs ./
RUN node test.mjs

FROM runtime AS production
