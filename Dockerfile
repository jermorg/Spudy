FROM node:22-alpine

ENV NODE_ENV=production
ENV WEB_PORT=4000

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY --chown=node:node . .

RUN printf '%s\n' \
    "const fs = require('fs');" \
    "if (process.getuid() === 0) {" \
    "  fs.mkdirSync('/app/data', { recursive: true });" \
    "  require('child_process').execFileSync('chown', ['-R', 'node:node', '/app/data']);" \
    "  process.setgroups([1000]); process.setgid(1000); process.setuid(1000);" \
    "}" > /usr/local/bin/drop-privileges.cjs

EXPOSE 4000

CMD ["node", "--no-warnings", "--require", "/usr/local/bin/drop-privileges.cjs", "index.js"]
