FROM node:22-slim
WORKDIR /app

COPY gemini/index.html ./gemini/index.html
COPY gemini/models.json ./gemini/models.json
COPY gemini/server ./gemini/server
COPY pyodide ./pyodide
COPY engine-src ./engine-src

ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080

CMD ["node", "gemini/server/server.js"]
