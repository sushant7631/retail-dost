# Runs Retail Dost on a small always-on host such as Fly.io or Railway.
# You do not need Docker on your laptop to try a call with ngrok.

FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY . .

ENV NODE_ENV=production
ENV PORT=8000

RUN chown -R node:node /app
USER node

EXPOSE 8000

CMD ["node", "index.js"]
