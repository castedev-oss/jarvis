// Dopo `tauri build` su macOS: rifà il dmg con dmgbuild, con lo sfondo
// (app/dmg/fondo.tiff), la freccia e le icone al loro posto. Tauri sistema la
// finestra con il Finder via AppleScript, che chiede un permesso e con CI=true
// salta del tutto; dmgbuild scrive il .DS_Store da solo.
// Su Linux e Windows non fa niente. Senza uv lascia il dmg di Tauri e lo dice.

import { existsSync, readFileSync, renameSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform !== "darwin") process.exit(0);

const app = fileURLToPath(new URL("..", import.meta.url));
const conf = JSON.parse(readFileSync(join(app, "src-tauri", "tauri.conf.json"), "utf8"));
const nome: string = conf.productName;
const versione: string = conf.version;
const arch = process.arch === "arm64" ? "aarch64" : "x64";

const bundle = join(app, "src-tauri", "target", "release", "bundle");
const pacchetto = join(bundle, "macos", `${nome}.app`);
if (!existsSync(pacchetto)) {
  console.error(`dmg: manca ${pacchetto}, prima tauri build`);
  process.exit(1);
}

if (!Bun.which("uvx")) {
  console.warn("dmg: uvx non c'è (https://docs.astral.sh/uv/), resta il dmg di Tauri senza sfondo");
  process.exit(0);
}

const cartella = join(bundle, "dmg");
mkdirSync(cartella, { recursive: true });
const finale = join(cartella, `${nome}_${versione}_${arch}.dmg`);
const temporaneo = `${finale}.nuovo.dmg`;

const proc = Bun.spawnSync(
  [
    "uvx", "dmgbuild==2.0.0",
    "-s", join(app, "dmg", "impostazioni.py"),
    "-D", `app=${pacchetto}`,
    "-D", `fondo=${join(app, "dmg", "fondo.tiff")}`,
    "-D", `icona=${join(app, "src-tauri", "icons", "icon.icns")}`,
    nome, temporaneo,
  ],
  { stdout: "inherit", stderr: "inherit" },
);
if (proc.exitCode !== 0) {
  console.error("dmg: dmgbuild non è riuscito");
  process.exit(1);
}
renameSync(temporaneo, finale);
console.log(`dmg: ${finale}`);
