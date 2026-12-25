# VulnVault application image.
#
# Deliberately not a minimal production image: drizzle-kit, tsx and Vitest are kept so
# migrations, seeding and the test suite can all be run *inside* the container, which is
# the point of containerising a local-first tool. Size is traded for that.

FROM node:26-bookworm-slim

# Chromium comes from apt rather than Puppeteer's own download: the Debian build is
# patched by the distro and matches the container's shared libraries. Fonts are needed
# or the exported PDF renders with tofu boxes instead of text.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        chromium \
        ca-certificates \
        fonts-liberation \
        fonts-dejavu-core \
        dumb-init \
    && rm -rf /var/lib/apt/lists/*

ENV PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    NEXT_TELEMETRY_DISABLED=1

WORKDIR /app

# Dependencies first so a source edit does not re-run npm ci.
COPY package.json package-lock.json .npmrc ./
RUN npm ci

COPY . .

# No DATABASE_URL here on purpose: the environment is validated on first use, not at
# import, so the build needs no placeholder. The real value is injected by compose.
RUN npm run build

# The app binds 0.0.0.0 *inside* the container; the loopback-only guarantee comes from
# the compose port mapping (127.0.0.1:3000:3000), not from the listen address here.
ENV NODE_ENV=production \
    HOSTNAME=0.0.0.0 \
    PORT=3000

# Installed while still root, since /usr/local/bin is not writable by the app user.
COPY --chmod=0755 docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

# Run unprivileged. This is not hygiene theatre: Chromium refuses to enable its own
# sandbox when running as root ("Running as root without --no-sandbox is not supported"),
# and the report renderer processes attacker-supplied strings, so the sandbox stays on
# and the process drops root instead.
RUN mkdir -p /app/data/uploads && chown -R node:node /app
USER node

EXPOSE 3000

ENTRYPOINT ["dumb-init", "--", "/usr/local/bin/docker-entrypoint.sh"]
CMD ["npm", "run", "start:container"]
