// Builds the desktop app (Windows and Linux) into desktop/PokeRogueGrafted:
//   node desktop/build.mjs
// It builds the game in PokéRogue's offline "app" mode and puts it inside the official Electron runtime,
// downloaded from Electron's GitHub releases and checked against the SHA-256 sums below. No extra packages.
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const APP_NAME = "PokeRogueGrafted";
const ELECTRON_VERSION = "45.6.1";
// The same sums are in the release's SHASUMS256.txt and in the electron npm package's checksums.json.
const ELECTRON_SHA256 = {
  "win32-x64": "e7677a96d51a3c6f4eb6b3d9fc68600f50720e31b9d9ce2f5afab1bbe091348d",
  "win32-arm64": "f359c6cd94b73532a42a4d2837994ccf52c45afb59b592dac12279f24476edc9",
  "linux-x64": "c0970f342bf3d1483195437015f1bb0d319478f6c3d210d538ed21e4222f6a3c",
  "linux-arm64": "1943c907c218ad10579a0cab7b2a0e19c4ad3c3c0206f571de58b1cdba536213",
};

const desktopDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.dirname(desktopDir);
const outDir = path.join(desktopDir, APP_NAME);
const cacheDir = path.join(desktopDir, ".cache");

// An optional argument picks another target, e.g. "win32-x64"
const target = process.argv[2] ?? `${process.platform}-${process.arch}`;
if (!ELECTRON_SHA256[target]) {
  console.error(`No desktop build for ${target}. Supported: ${Object.keys(ELECTRON_SHA256).join(", ")}.`);
  process.exit(1);
}
const isWindows = target.startsWith("win32");

const sha256 = file => createHash("sha256").update(fs.readFileSync(file)).digest("hex");

async function getElectron() {
  const name = `electron-v${ELECTRON_VERSION}-${target}.zip`;
  const file = path.join(cacheDir, name);
  if (!fs.existsSync(file) || sha256(file) !== ELECTRON_SHA256[target]) {
    console.log(`Downloading ${name}...`);
    const url = `https://github.com/electron/electron/releases/download/v${ELECTRON_VERSION}/${name}`;
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Download failed (${response.status}): ${url}`);
    }
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  }
  if (sha256(file) !== ELECTRON_SHA256[target]) {
    fs.rmSync(file);
    throw new Error(`${name} doesn't match its expected SHA-256. Deleted it; nothing was installed.`);
  }
  return file;
}

/** Lists a zip's entries (stored or deflated, no zip64) with nothing but Node. */
function* zipEntries(zip) {
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) {
    end--;
  }
  if (end < 0) {
    throw new Error("Not a zip file");
  }
  const count = zip.readUInt16LE(end + 10);
  let pos = zip.readUInt32LE(end + 16);
  if (count === 0xffff || pos === 0xffffffff) {
    throw new Error("zip64 files aren't supported");
  }
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error("Unreadable zip entry");
    }
    const nameLength = zip.readUInt16LE(pos + 28);
    const header = zip.readUInt32LE(pos + 42);
    const start = header + 30 + zip.readUInt16LE(header + 26) + zip.readUInt16LE(header + 28);
    yield {
      name: zip.toString("utf8", pos + 46, pos + 46 + nameLength),
      method: zip.readUInt16LE(pos + 10),
      // Unix permissions, when the zip was made on Unix
      mode: zip.readUInt8(pos + 5) === 3 ? zip.readUInt32LE(pos + 38) >>> 16 : 0,
      packed: zip.subarray(start, start + zip.readUInt32LE(pos + 20)),
    };
    pos += 46 + nameLength + zip.readUInt16LE(pos + 30) + zip.readUInt16LE(pos + 32);
  }
}

function unzip(zipFile, dir) {
  for (const { name, method, mode, packed } of zipEntries(fs.readFileSync(zipFile))) {
    const file = path.join(dir, name);
    if (!file.startsWith(dir + path.sep)) {
      throw new Error(`Unsafe path in zip: ${name}`);
    }
    if (name.endsWith("/")) {
      fs.mkdirSync(file, { recursive: true });
      continue;
    }
    if (method !== 0 && method !== 8) {
      throw new Error(`Unsupported compression in zip: ${name}`);
    }
    const data = method === 8 ? zlib.inflateRawSync(packed) : packed;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if ((mode & 0o170000) === 0o120000) {
      fs.symlinkSync(data.toString(), file);
      continue;
    }
    fs.writeFileSync(file, data);
    if (mode && process.platform !== "win32") {
      fs.chmodSync(file, mode & 0o777);
    }
  }
}

function moveDir(from, to) {
  try {
    fs.renameSync(from, to);
  } catch {
    fs.cpSync(from, to, { recursive: true });
    fs.rmSync(from, { recursive: true, force: true });
  }
}

// On Windows pnpm links packages by absolute path, so they stop resolving when the folder is moved
if (!fs.existsSync(path.join(rootDir, "node_modules", "vite", "bin", "vite.js"))) {
  console.error(
    "The game's packages aren't installed in this folder (moving the folder breaks them).\n"
      + 'Delete the "node_modules" folder, run "pnpm install --frozen-lockfile", then run this again.',
  );
  process.exit(1);
}

const electronZip = await getElectron();

console.log("Building the game...");
try {
  execSync("pnpm build:app", { cwd: rootDir, stdio: "inherit" });
} catch {
  console.error("\nThe game didn't build: see the error above.");
  process.exit(1);
}

console.log("Putting the app together...");
try {
  fs.rmSync(outDir, { recursive: true, force: true });
} catch {
  console.error(`Couldn't replace ${outDir}. Close the game and run this again.`);
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });
unzip(electronZip, outDir);

const exe = path.join(outDir, isWindows ? `${APP_NAME}.exe` : APP_NAME);
fs.renameSync(path.join(outDir, isWindows ? "electron.exe" : "electron"), exe);

const appDir = path.join(outDir, "resources", "app");
fs.rmSync(path.join(outDir, "resources", "default_app.asar"), { force: true });
fs.mkdirSync(appDir, { recursive: true });
fs.copyFileSync(path.join(desktopDir, "main.cjs"), path.join(appDir, "main.cjs"));
const { version } = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
fs.writeFileSync(
  path.join(appDir, "package.json"),
  `${JSON.stringify({ name: APP_NAME.toLowerCase(), productName: APP_NAME, version, main: "main.cjs" }, null, 2)}\n`,
);
moveDir(path.join(rootDir, "dist"), path.join(appDir, "game"));

console.log(`\nDone. Start the game with:\n  ${exe}`);
