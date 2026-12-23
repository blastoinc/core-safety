export interface HashPlugin {
  match(bytes: Uint8Array): Promise<string | null>;
}
