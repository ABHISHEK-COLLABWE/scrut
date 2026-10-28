/**
 * Structural declarations for `yauzl`.
 *
 * yauzl is CommonJS and ships no declarations of its own, so its types normally
 * come from the ambient `@types/yauzl` package. That resolved during local
 * development only because npm hoists the repository root's copy next to this
 * workspace. A clean install of this workspace alone cannot see it, which is
 * exactly how the first Vercel build failed:
 *
 *   src/lib/pipeline/extract.ts(5,28): error TS7016:
 *   Could not find a declaration file for module 'yauzl'.
 *
 * Declaring only the members this project actually uses keeps the build
 * independent of where — or whether — that ambient package is installed, and
 * still type-checks the call sites rather than letting them degrade to `any`.
 *
 * If the full `@types/yauzl` is ever added, this declaration takes precedence;
 * extend it here when new members are used.
 */
declare module "yauzl" {
  export interface Entry {
    /** Path inside the archive, using forward slashes. */
    fileName: string;
    /** Size after decompression, used for bomb guards. */
    uncompressedSize: number;
    /** Size as stored in the archive, the denominator of the bomb ratio. */
    compressedSize: number;
    /** Zip-host version: high byte 3 means Unix, where mode bits are meaningful. */
    versionMadeBy: number;
    /** Unix mode in the high 16 bits when the archive was made on Unix. */
    externalFileAttributes: number;
  }

  export interface ZipFile {
    entryCount: number;
    readEntry(): void;
    close(): void;
    openReadStream(
      entry: Entry,
      cb: (err: Error | null, stream?: NodeJS.ReadableStream) => void
    ): void;
    on(event: "entry", cb: (entry: Entry) => void): void;
    on(event: "end", cb: () => void): void;
    on(event: "error", cb: (err: Error) => void): void;
  }

  export function open(
    path: string,
    options: { lazyEntries?: boolean; autoClose?: boolean },
    cb: (err: Error | null, zipfile?: ZipFile) => void
  ): void;

  export function fromBuffer(
    buffer: Buffer,
    options: { lazyEntries?: boolean; autoClose?: boolean },
    cb: (err: Error | null, zipfile?: ZipFile) => void
  ): void;
}
