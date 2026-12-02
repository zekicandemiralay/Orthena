# Node's current long-term support release (security fixes until 2028).
FROM node:24-alpine
WORKDIR /app
# better-sqlite3 may have no prebuilt binary for this Node/musl combination;
# the toolchain lets npm compile it from source as a fallback.
RUN apk add --no-cache python3 make g++ su-exec
# Exactly the versions in the lockfile (the ones the tests ran with).
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY entrypoint.sh /usr/local/bin/orthena-entrypoint
RUN chmod 755 /usr/local/bin/orthena-entrypoint
EXPOSE 3011
# Starts as root only to hand the data folders to the "node" user, then drops to it.
ENTRYPOINT ["orthena-entrypoint"]
CMD ["node", "src/index.js"]
