// Binding nativo di PvRecorder (Picovoice, Apache-2.0): cattura del microfono a 16 kHz,
// mono, Int16, con binari già compilati. Non serve account né chiave.
// Il require ha percorsi letterali, così `bun build --compile` include il .node giusto.

export interface PvNativo {
  version(): string;
  sample_rate(): number;
  get_available_devices(): string[];
  init(frameLength: number, deviceIndex: number, bufferedFrames: number): { handle: unknown; status: number };
  start(h: unknown): number;
  stop(h: unknown): number;
  read(h: unknown, pcm: Int16Array): number;
  get_selected_device(h: unknown): string;
  delete(h: unknown): void;
}

export function caricaPv(): PvNativo {
  const chiave = `${process.platform}-${process.arch}`;
  switch (chiave) {
    case "darwin-arm64": return require("@picovoice/pvrecorder-node/lib/mac/arm64/pv_recorder.node");
    case "darwin-x64": return require("@picovoice/pvrecorder-node/lib/mac/x86_64/pv_recorder.node");
    case "linux-x64": return require("@picovoice/pvrecorder-node/lib/linux/x86_64/pv_recorder.node");
    case "win32-x64": return require("@picovoice/pvrecorder-node/lib/windows/amd64/pv_recorder.node");
    case "win32-arm64": return require("@picovoice/pvrecorder-node/lib/windows/arm64/pv_recorder.node");
    default: throw new Error(`microfono: piattaforma non supportata (${chiave})`);
  }
}
