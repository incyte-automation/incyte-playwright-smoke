FROM mcr.microsoft.com/playwright:v1.61.1-noble

WORKDIR /app

ENV CI=true

COPY package*.json ./

RUN npm ci

COPY . .

RUN mkdir -p /app/playwright-report \
    /app/test-results \
    /app/reports/rich-report \
    && chown -R 1000:1000 /app

USER 1000:1000

CMD ["npx","playwright","test"]