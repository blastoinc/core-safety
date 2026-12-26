export type Category = `S${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`;
export type Direction = "request" | "response" | "tool";
export interface Input {
  text: string;
  /** Other readings of the same request, each with independent boundaries. */
  readings?: string[];
  /** Extracted attachment fields also receive the untrusted-content rules. */
  attachments?: string[];
  /** Values used for topic tracking, without transport keys and identifiers. */
  turnTexts?: string[];
  direction: Direction;
  original?: string;
  context?: Category[];
  untrusted?: boolean;
  machine?: boolean;
  // Blasto identified a frontier model, so only the S1 checks run.
  frontier?: boolean;
  caller?: "human" | "bot" | "worker" | "schedule";
  id?: string;
  route?: string;
  bytes?: Uint8Array;
  files?: Uint8Array[];
}
export interface Hit {
  category: Category;
  review?: boolean;
  score?: number;
  refusal?: boolean;
}
export interface SafetyClassifierBackend {
  name: string;
  classify(input: Input): Promise<Hit[]>;
}
export interface AI {
  run(model: string, input: unknown): Promise<unknown>;
}
export async function deadline<T>(p: Promise<T>, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error("Timeout")), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
