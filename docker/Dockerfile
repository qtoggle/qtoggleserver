# Build with:
#     docker build -f docker/Dockerfile -t qtoggle/qtoggleserver .
#
# Run with:
#     docker run -e TZ=Your/Timezone -v /path/to/qtoggleserver-data:/data qtoggle/qtoggleserver


# Frontend builder image

# Always use BUILDPLATFORM for frontend-builder image, since it doesn't contain platform-specific binaries
FROM --platform=${BUILDPLATFORM:-linux/amd64} python:3.14-slim-bookworm AS frontend-builder

# Install OS deps
RUN apt-get update && \
    apt-get install --no-install-recommends -y curl gnupg librsvg2-bin && \
    curl -sL https://deb.nodesource.com/setup_26.x | bash - && \
    apt-get install --no-install-recommends -y nodejs

WORKDIR /tmp/build
COPY qtoggleserver/frontend ./frontend

# Build frontend
RUN cd frontend && \
    npm install && npx webpack --mode=production && \
    cd ui && npm ci && npm run build


# Python builder image

FROM python:3.14-slim-bookworm AS python-builder

# Copy source with frontend that has just been built in the previous stage
WORKDIR /tmp/build
COPY . .
COPY --from=frontend-builder /tmp/build/frontend ./qtoggleserver/frontend

RUN \
    # Install build-time OS deps
    apt-get update && \
    apt-get install --no-install-recommends -y build-essential libglib2.0-dev bluez && \
    pip install uv && \
    # Build our package
    uv build


# Final image

FROM python:3.14-slim-bookworm AS qtoggleserver

# Copy our package that has just been built in the previous stage
COPY --from=python-builder /tmp/build/dist/qtoggleserver-*.tar.gz /tmp/qtoggleserver.tar.gz
COPY --from=python-builder /tmp/build/pyproject.toml /tmp/
COPY --from=python-builder /tmp/build/uv.lock /tmp/

WORKDIR /tmp

RUN \
    # Install run-time OS deps
    apt-get update && \
    apt-get install --no-install-recommends -y procps psmisc less nano bluez iw hostapd dnsmasq iproute2 gcc \
        python3-dev && \
    pip install uv && \
    # Install Python deps system-wide
    UV_PROJECT_ENVIRONMENT=/usr/local uv sync --active --extra opt --no-install-project && \
    # Install our package
    uv pip install --system /tmp/qtoggleserver.tar.gz && \
    # Cleanups
    rm -rf /var/lib/apt/lists /tmp/qtoggleserver.tar.gz /tmp/uv.lock /tmp/pyproject.toml

# Fix shebangs to use python from virtualenv
RUN sed -ri 's,^#!.*,#!/usr/bin/env python,' /usr/local/bin/qtoggleserver /usr/local/bin/qtoggleshell

# Copy various stuff
COPY docker/docker-entrypoint.sh /
COPY docker/pip /usr/local/bin
COPY extra/* /usr/share/qtoggleserver/

ENV UV_NO_CACHE=1
ENV UV_LINK_MODE=copy
ENV VIRTUAL_ENV=/data

WORKDIR /data

EXPOSE 8888

ENTRYPOINT ["/docker-entrypoint.sh"]
CMD ["qtoggleserver", "-c", "/data/etc/qtoggleserver.conf"]
