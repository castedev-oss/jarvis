// PATH dell'utente. Un'app aperta dal Finder (o da un launcher su Linux) riceve un PATH minimo,
// senza Homebrew, nvm, bun: npx e i CLI degli agenti non si troverebbero. Chiediamo il PATH
// alla shell di login dell'utente, come fa un terminale, e lo uniamo a quello che abbiamo.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

const SEGNO = "__jarvis_path__";

export function completaPath() {
  if (process.platform === "win32") return;
  const attuale = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  const daShell: string[] = [];
  const shell = process.env.SHELL || (process.platform === "darwin" ? "/bin/zsh" : "/bin/bash");
  try {
    // -i -l: carica .zprofile/.zshrc (nvm sta spesso lì). Il segno isola il PATH dall'output dei file rc.
    const r = Bun.spawnSync([shell, "-ilc", `printf '${SEGNO}%s${SEGNO}' "$PATH"`], {
      stdin: "ignore", stderr: "ignore", timeout: 5000, env: { ...process.env, TERM: "dumb" },
    });
    const m = new RegExp(`${SEGNO}(.*?)${SEGNO}`).exec(r.stdout.toString());
    if (m?.[1]) daShell.push(...m[1].split(delimiter));
  } catch { /* shell non disponibile: restano i percorsi noti */ }
  const casa = homedir();
  // gli installatori ufficiali di Claude Code, OpenCode e Grok mettono il comando in queste cartelle
  const noti = ["/opt/homebrew/bin", "/usr/local/bin", join(casa, ".bun/bin"), join(casa, ".local/bin"), join(casa, ".volta/bin"), join(casa, ".opencode/bin"), join(casa, ".grok/bin")];
  const tutti = [...new Set([...daShell, ...attuale, ...noti])].filter((d) => d && existsSync(d));
  process.env.PATH = tutti.join(delimiter);
}

/**
 * Dove sta un comando, con il PATH di adesso. `Bun.which` da solo usa quello con cui il processo è
 * partito e non vede quello completato qui sopra: dal Finder gli agenti risultavano "non installati".
 */
export function trova(cmd: string): string | null {
  return Bun.which(cmd, { PATH: process.env.PATH ?? "" });
}
