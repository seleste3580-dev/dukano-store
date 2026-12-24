FROM node:24-alpine
WORKDIR /app
COPY package.json ./
COPY server server
COPY site site
COPY admin admin
RUN mkdir /data && chown node:node /data
USER node
ENV NODE_ENV=production DATA_DIR=/data PORT=8080
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=4s --start-period=10s CMD wget -qO /dev/null http://127.0.0.1:8080/api/health || exit 1
CMD ["node", "server/index.js"]
