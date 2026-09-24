# Isolation is the product here: the base image holds ONLY the runtime and the
# attack engine. No platform secrets, no database clients, no cloud CLIs — an
# uploaded app that inspects its own container finds nothing worth stealing and
# nowhere to pivot.
FROM node:22-bookworm-slim

# nuclei is the only extra binary: the DAST engine itself.
ARG NUCLEI_VERSION=3.3.9
RUN apt-get update \
  && apt-get install -y --no-install-recommends curl ca-certificates \
  && curl -sL "https://github.com/projectdiscovery/nuclei/releases/download/v${NUCLEI_VERSION}/nuclei_${NUCLEI_VERSION}_linux_arm64.zip" -o /tmp/nuclei.zip \
  && unzip -o /tmp/nuclei.zip -d /usr/local/bin nuclei \
  && rm -rf /tmp/nuclei.zip /var/lib/apt/lists/*

WORKDIR /sandbox

# The supervisor script is the only trusted code in the image.
COPY worker.mjs /sandbox/worker.mjs

# Run as an unprivileged user: the uploaded app cannot write outside its dir,
# and even a container escape starts from a user with no capabilities.
RUN useradd -m -u 10001 sandbox \
  && mkdir -p /sandbox/target /sandbox/out \
  && chown -R sandbox:sandbox /sandbox
USER sandbox

ENV PORT=8080 \
    NODE_ENV=production
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --retries=2 \
  CMD node -e "fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "/sandbox/worker.mjs"]
