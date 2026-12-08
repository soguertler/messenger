FROM node:24-bookworm AS build
WORKDIR /workspace

ENV PATH=/root/.cargo/bin:$PATH \
    RUSTUP_TOOLCHAIN=nightly-2026-04-01 \
    CARGO_NET_GIT_FETCH_WITH_CLI=true
RUN curl --proto '=https' --tlsv1.2 -fsSL https://sh.rustup.rs | sh -s -- -y --default-toolchain none \
    && rustup toolchain install "$RUSTUP_TOOLCHAIN" --profile minimal --target wasm32-unknown-unknown \
    && npm install --global pnpm@11.5.0 wasm-pack@0.15.1

COPY .cargo .cargo
COPY packages/bindings/Cargo.toml packages/bindings/Cargo.lock packages/bindings/
COPY packages/bindings/vendor packages/bindings/vendor
# Cache dependencies independently of bindings source changes. Remove the placeholder artifact before copying the real crate.
RUN mkdir -p packages/bindings/src && touch packages/bindings/src/lib.rs \
    && cd packages/bindings \
    && cargo build --target wasm32-unknown-unknown --release --locked \
    && cargo clean --target wasm32-unknown-unknown --release -p messenger-bindings --offline
COPY packages/bindings/src packages/bindings/src
RUN cd packages/bindings && wasm-pack build --target web --out-dir pkg --release . --locked --offline

COPY . .
RUN pnpm install --frozen-lockfile \
    && MESSENGER_STATIC=1 pnpm -F @messenger/app build

FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /workspace/packages/app/dist/client /usr/share/nginx/html
