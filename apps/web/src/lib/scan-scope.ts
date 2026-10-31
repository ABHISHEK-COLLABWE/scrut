/**
 * What the scanner can actually read.
 *
 * The extractor used to write every entry of the archive to /tmp: dependency
 * trees, VCS history, build output, images, fonts, video. No consumer reads
 * any of it — every scanner and the repo map skip those directories, the
 * scanners cap the bytes they will read, and the analyst reads 25 files. On a
 * 512 MB function disk that turned ordinary projects into "archive too large"
 * failures, and it did so while the public copy promised node_modules was
 * skipped automatically.
 *
 * One list, shared by the browser packer and the server extractor, so a folder
 * upload and a zip of the same folder produce the same scan.
 */

/** Directory segments no scanner reads. Lower-cased on both sides. */
export const SKIP_SEGMENTS = new Set([
  "node_modules",
  "bower_components",
  ".git",
  ".hg",
  ".svn",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".output",
  ".angular",
  ".expo",
  "dist",
  "build",
  "out",
  "coverage",
  ".cache",
  ".turbo",
  ".parcel-cache",
  ".yarn",
  ".pnpm-store",
  ".gradle",
  ".idea",
  ".venv",
  "venv",
  "__pycache__",
  "vendor",
  "target",
  "obj",
  "pods",
  "deriveddata",
]);

/**
 * Extensions that hold bytes no scanner in this product can analyse:
 * media, fonts, archives, compiled objects, databases and office documents.
 * Text formats stay — including SVG, which is XML and can carry script.
 */
export const SKIP_EXTENSIONS = new Set([
  // images
  "png", "jpg", "jpeg", "gif", "webp", "avif", "ico", "bmp", "tif", "tiff",
  "psd", "ai", "sketch", "fig", "xcf", "heic", "heif",
  // audio / video
  "mp4", "mov", "avi", "mkv", "webm", "wmv", "flv", "m4v", "mpg", "mpeg",
  "mp3", "wav", "flac", "aac", "ogg", "m4a", "opus",
  // fonts
  "woff", "woff2", "ttf", "otf", "ttc", "eot",
  // archives and packages
  "zip", "gz", "tgz", "bz2", "xz", "7z", "rar", "jar", "war", "ear", "apk",
  "ipa", "dmg", "iso", "tar", "zst",
  // compiled and object files
  "exe", "dll", "so", "dylib", "bin", "o", "a", "lib", "class", "pyc", "pyo",
  "wasm", "node", "pdb",
  // data stores and documents
  "db", "sqlite", "sqlite3", "mdb", "ldb", "pdf", "doc", "docx", "xls", "xlsx",
  "ppt", "pptx", "odt", "ods", "odp", "epub",
]);

/** Path segments (directories, not the file name) that make an entry noise. */
export function isIgnoredPath(path: string): boolean {
  const parts = path.split("/");
  for (let i = 0; i < parts.length - 1; i++) {
    if (SKIP_SEGMENTS.has(parts[i]!.toLowerCase())) return true;
  }
  return false;
}

/** The packer's entry filter: anything under an ignored directory. */
export function shouldSkipPath(path: string): boolean {
  return isIgnoredPath(path);
}

/**
 * Whether one archive entry is worth extracting for scanning.
 *
 * Generated bundles and source maps are excluded here too: every scanner
 * already refuses `.min.js`, and a `.map` is generated JSON that only bloats
 * the tree.
 */
export function isScannableEntry(name: string, sizeBytes: number, maxBytes: number): boolean {
  if (sizeBytes > maxBytes) return false;
  if (isIgnoredPath(name)) return false;

  const base = (name.split("/").pop() ?? "").toLowerCase();
  if (base.endsWith(".min.js") || base.endsWith(".min.css") || base.endsWith(".map")) {
    return false;
  }
  const dot = base.lastIndexOf(".");
  const ext = dot > 0 ? base.slice(dot + 1) : "";
  return !SKIP_EXTENSIONS.has(ext);
}
