FROM node:26-bookworm

RUN npm install -g @deepseek-ai/dsh@0.3.0-rc.4 node-addon-require-builtin-linux-x64-gnu@0.1.10

COPY dsh/start.mjs /opt/dsh-e2e/start.mjs
ENV DSH_HOME=/tmp/dsh-home

ENTRYPOINT ["node", "/opt/dsh-e2e/start.mjs"]
