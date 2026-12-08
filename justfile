#!/usr/bin/env -S just --justfile

set shell := ["bash", "-cu"]

_default:
    @just --list -u

install:
    pnpm install

ci:
    pnpm install --frozen-lockfile

generate:
    pnpm -F @messenger/bindings build

generate-dev:
    pnpm -F @messenger/bindings build --no-opt

dev *args: generate-dev
    pnpm -F @messenger/app dev {{ args }}

dev-poryzwatch *args:
    pnpm -F @messenger/poryzwatch dev {{ args }}

build: generate
    pnpm -F @messenger/app build

typecheck: build
    pnpm -F @messenger/app typecheck
    pnpm -F @messenger/poryzwatch typecheck
    pnpm -F @messenger/shadcn exec tsc --noEmit

lint: lint-ts lint-rust

lint-ts: build
    oxfmt --check
    oxlint --type-aware --type-check

lint-rust:
    cargo clippy --manifest-path packages/bindings/Cargo.toml --target wasm32-unknown-unknown

fmt: fmt-ts fmt-rust

fmt-ts:
    oxfmt

fmt-rust:
    cargo fmt --manifest-path packages/bindings/Cargo.toml

test: typecheck
    pnpm -F @messenger/poryzwatch build
    pnpm -F @messenger/poryzwatch test

shadcn *args:
    pnpm -F @messenger/shadcn exec shadcn {{ args }}
