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
COPY packages/bindings/src packages/bindings/src
COPY packages/bindings/vendor packages/bindings/vendor
RUN cd packages/bindings && wasm-pack build --target web --out-dir pkg --release

COPY . .
RUN pnpm install --frozen-lockfile \
    && MESSENGER_STATIC=1 pnpm -F @messenger/app build \
    && pnpm --filter './packages/widgets/*' build \
    && mkdir -p packages/app/dist/client/widgets \
    && for widget in packages/widgets/*; do \
        cp -R "$widget/dist" "packages/app/dist/client/widgets/${widget##*/}" || exit 1; \
    done

FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /workspace/packages/app/dist/client /usr/share/nginx/html
