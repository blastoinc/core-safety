import program from "#blasto-program";

const encoder = new TextEncoder();
type Operation =
  "route" | "fast" | "payload" | "normalize" | "rule" | "classify" | "validate" | "combine";

// Share compiled code only. Each WASI command owns its memory, argv and stdout.
export function runBlasto(operation: Operation, value: string, option = "") {
  const args = ["core-safety", operation, value, option].map((s) => {
    if (s.includes("\0")) throw Error("Invalid WASI argument");
    return encoder.encode(`${s}\0`);
  });
  const size = args.reduce((sum, arg) => sum + arg.length, 0);
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let output = "";
  let memory: WebAssembly.Memory;
  const view = () => new DataView(memory.buffer);
  const exited = Symbol();
  const instance = new WebAssembly.Instance(program, {
    wasi_snapshot_preview1: {
      args_sizes_get(count: number, bytes: number) {
        view().setUint32(count, args.length, true);
        view().setUint32(bytes, size, true);
        return 0;
      },
      args_get(argv: number, buffer: number) {
        const data = new Uint8Array(memory.buffer);
        for (const arg of args) {
          view().setUint32(argv, buffer, true);
          data.set(arg, buffer);
          argv += 4;
          buffer += arg.length;
        }
        return 0;
      },
      environ_sizes_get(count: number, bytes: number) {
        view().setUint32(count, 0, true);
        view().setUint32(bytes, 0, true);
        return 0;
      },
      environ_get() {
        return 0;
      },
      clock_time_get(id: number, _precision: bigint, ptr: number) {
        const ms = id === 0 ? Date.now() : performance.now();
        view().setBigUint64(ptr, BigInt(Math.floor(ms * 1e6)), true);
        return 0;
      },
      fd_write(fd: number, vectors: number, count: number, written: number) {
        if (fd !== 1) throw Error("Blasto command failed");
        const data = view();
        let total = 0;
        for (let i = 0; i < count; i++, vectors += 8) {
          const ptr = data.getUint32(vectors, true);
          const length = data.getUint32(vectors + 4, true);
          output += decoder.decode(new Uint8Array(memory.buffer, ptr, length), { stream: true });
          total += length;
        }
        data.setUint32(written, total, true);
        return 0;
      },
      proc_exit(code: number) {
        if (code !== 0) throw Error("Blasto command failed");
        throw exited;
      },
    },
  });
  memory = instance.exports.memory as WebAssembly.Memory;
  try {
    (instance.exports._start as () => void)();
  } catch (error) {
    if (error !== exited) throw error;
  }
  output += decoder.decode();
  if (!output.endsWith("\n")) throw Error("Incomplete Blasto output");
  return output.slice(0, -1);
}
