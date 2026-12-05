FROM node:24-alpine

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev || npm install --omit=dev

COPY server.js start.sh ./
RUN chmod +x start.sh

ENV NODE_ENV=production
ENV PORT=9000

EXPOSE 9000

CMD ["sh", "start.sh"]
