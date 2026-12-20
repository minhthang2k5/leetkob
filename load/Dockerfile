FROM node:20-alpine

WORKDIR /app

COPY src/load-test.mjs /app/load-test.mjs

USER node

ENTRYPOINT ["node", "/app/load-test.mjs"]
