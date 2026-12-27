FROM node:26-bookworm

RUN npm install -g @deepseek-ai/dsh@0.4.0-rc.1 @getpaseo/cli@0.22.1 node-addon-require-builtin-linux-x64-gnu@0.1.10

ENV DSH_HOME=/tmp/dsh-home PASEO_RELAY_ENABLED=false PASEO_LISTEN=0.0.0.0:6767
COPY dsh/config.json /tmp/paseo/config.json
ENTRYPOINT ["paseo", "daemon", "run", "--home", "/tmp/paseo"]
