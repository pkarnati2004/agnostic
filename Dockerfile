FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends tmux git ca-certificates && rm -rf /var/lib/apt/lists/*
COPY build/npm/agnostic-dev-*.tgz /tmp/
RUN npm install -g /tmp/agnostic-dev-*.tgz && rm -rf /tmp/*.tgz /root/.npm
ENV AGNOSTIC_CONTAINER=1 NPM_CONFIG_PREFIX=/home/node/.npm-global PATH=/home/node/.npm-global/bin:$PATH
USER node
WORKDIR /home/node
CMD ["node", "/usr/local/lib/node_modules/agnostic-dev/dist/agnd.js", "run"]
