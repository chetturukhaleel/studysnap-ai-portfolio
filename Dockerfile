FROM node:26.15.1-bookworm-slim

ENV NODE_ENV=production \
    FFMPEG_PATH=/usr/bin/ffmpeg \
    FFPROBE_PATH=/usr/bin/ffprobe

RUN apt-get update \
    && apt-get install --yes --no-install-recommends \
      ca-certificates curl ffmpeg=7:5.1.9-0+deb12u1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY client/package.json client/package-lock.json ./client/
RUN npm ci --prefix client
COPY client ./client
RUN npm --prefix client run build

COPY server/package.json server/package-lock.json ./server/
COPY server/scripts ./server/scripts
RUN VERIFY_FFMPEG=1 npm ci --prefix server --omit=dev
COPY server ./server
RUN VERIFY_FFMPEG=1 bash server/scripts/install-linux-media-tools.sh /app/server/bin/yt-dlp \
    && mkdir -p /app/server/src/uploads \
    && chown -R node:node /app/server/src/uploads

ENV YTDLP_PATH=/app/server/bin/yt-dlp
USER node
EXPOSE 10000
CMD ["npm", "--prefix", "server", "start"]
