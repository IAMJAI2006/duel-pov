FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY scripts/ ./scripts/
RUN npm ci --omit=dev --no-fund --no-audit
COPY public/ ./public/
COPY server/ ./server/
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
EXPOSE 3000
USER node
CMD ["node","server/index.js"]
