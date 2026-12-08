import { execFileSync } from "node:child_process";
import { cp, mkdir, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const service = process.env.VITE_MATRIXRTC_AUTH_URL;
if (service && new URL(service).protocol !== "https:") {
  throw new Error("MatrixRTC authorization service requires HTTPS");
}
const dest = new URL("../public/room-call/", import.meta.url);
const manifest = fileURLToPath(new URL("../../bindings/Cargo.toml", import.meta.url));
const metadata = JSON.parse(
  execFileSync(
    "cargo",
    [
      "metadata",
      "--locked",
      "--format-version",
      "1",
      "--filter-platform",
      "wasm32-unknown-unknown",
      "--manifest-path",
      manifest,
    ],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  ),
);
const rtc = metadata.packages.find((pkg) => pkg.name === "matrix-rtc-wasm");
const root = resolve(dirname(rtc.manifest_path), "../..");
await rm(new URL("../public/element-call/", import.meta.url), { recursive: true, force: true });
await mkdir(dest, { recursive: true });
await cp(resolve(root, "web/src/matrix-rtc-call.mjs"), new URL("matrix-rtc-call.mjs", dest));
for (const name of ["LICENSE", "LICENSE-COMMERCIAL"])
  await cp(resolve(root, name), new URL(name, dest));
const suppressor = new URL(import.meta.resolve("@sapphi-red/web-noise-suppressor"));
await cp(new URL("../LICENSE", suppressor), new URL("LICENSE-web-noise-suppressor", dest));
await cp(new URL("index.js", suppressor), new URL("noise-suppressor.js", dest));
for (const file of ["rnnoise/workletProcessor.js", "rnnoise.wasm", "rnnoise_simd.wasm"]) {
  await cp(new URL(file, suppressor), new URL(file, dest));
}
await cp(new URL("./microphone.js", import.meta.url), new URL("microphone.js", dest));
