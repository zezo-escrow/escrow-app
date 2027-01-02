FROM node:22-slim
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY server.js ./
COPY server-strings.js ./
COPY public ./public
ENV DATA_DIR=/data
ENV PORT=10000
EXPOSE 10000
CMD ["node", "server.js"]
