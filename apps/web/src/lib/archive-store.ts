import { randomUUID } from "node:crypto";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";

/**
 * Where an uploaded archive lives while its scan runs.
 *
 * The archive is the visitor's source code, and it is only needed from upload
 * until the pipeline has extracted it — the pipeline clears it in `finally`.
 * Object storage takes those megabytes out of the backend's write path
 * entirely; without a bucket they go to Convex storage, one slice at a time.
 *
 * Config is one bucket plus credentials:
 *
 *   ARCHIVE_S3_BUCKET, ARCHIVE_S3_REGION,
 *   ARCHIVE_S3_ACCESS_KEY_ID, ARCHIVE_S3_SECRET_ACCESS_KEY,
 *   ARCHIVE_S3_ENDPOINT (optional: R2, MinIO, any S3-compatible gateway)
 *
 * Without a bucket the store uses Convex storage, so local dev and a
 * deployment that has not been provisioned yet keep working exactly as before.
 */

export type ArchiveBackend = "s3" | "db";

export interface ArchiveStoreConfig {
  bucket: string;
  region: string;
  endpoint?: string;
  accessKeyId: string;
  secretAccessKey: string;
}

function configFrom(env: Record<string, string | undefined>): ArchiveStoreConfig | null {
  const bucket = env.ARCHIVE_S3_BUCKET?.trim();
  const accessKeyId = env.ARCHIVE_S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.ARCHIVE_S3_SECRET_ACCESS_KEY?.trim();
  if (!bucket || !accessKeyId || !secretAccessKey) return null;
  return {
    bucket,
    region: env.ARCHIVE_S3_REGION?.trim() || "us-east-1",
    endpoint: env.ARCHIVE_S3_ENDPOINT?.trim() || undefined,
    accessKeyId,
    secretAccessKey,
  };
}

const storeConfig = configFrom(process.env);

/** "s3" when a bucket and credentials are present, "db" otherwise. */
export function archiveBackend(): ArchiveBackend {
  return storeConfig ? "s3" : "db";
}

/** True when new uploads go to object storage instead of the scan row. */
export function archiveStoreConfigured(): boolean {
  return storeConfig !== null;
}

/**
 * Object key for one run. Random rather than derived from the scan id: the key
 * is minted before the row exists, so a failed insert cannot leave a row
 * pointing at an object that was never written.
 */
export function archiveKey(): string {
  return `scans/${randomUUID()}.zip`;
}

let client: S3Client | null = null;

function s3(): S3Client {
  if (!storeConfig) throw new Error("archive store is not configured");
  client ??= new S3Client({
    region: storeConfig.region,
    // MinIO and most S3-compatible gateways only speak path-style addressing.
    ...(storeConfig.endpoint
      ? { endpoint: storeConfig.endpoint, forcePathStyle: true }
      : {}),
    credentials: {
      accessKeyId: storeConfig.accessKeyId,
      secretAccessKey: storeConfig.secretAccessKey,
    },
  });
  return client;
}

export class ArchiveStoreError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "ArchiveStoreError";
  }
}

/** Upload one archive. Throws ArchiveStoreError so the route can answer honestly. */
export async function putArchive(key: string, body: Uint8Array): Promise<void> {
  try {
    await s3().send(
      new PutObjectCommand({
        Bucket: storeConfig!.bucket,
        Key: key,
        Body: body,
        ContentType: "application/zip",
        ContentLength: body.byteLength,
      }),
      // The object store used to be the one unbounded wait in the intel path:
      // a hung endpoint strands a scan in "running" with nobody to flip it.
      // Every call carries a hard ceiling now.
      { abortSignal: AbortSignal.timeout(30_000) }
    );
  } catch (err) {
    throw new ArchiveStoreError("Could not store the uploaded archive.", { cause: err });
  }
}

/** Read one archive back for the pipeline. */
export async function getArchive(key: string): Promise<Uint8Array> {
  try {
    const res = await s3().send(
      new GetObjectCommand({ Bucket: storeConfig!.bucket, Key: key }),
      { abortSignal: AbortSignal.timeout(30_000) }
    );
    if (!res.Body) throw new Error("empty object body");
    return await res.Body.transformToByteArray();
  } catch (err) {
    throw new ArchiveStoreError("Could not read the uploaded archive.", { cause: err });
  }
}

/**
 * Remove one archive. Best-effort by design: the scan is already over, and a
 * missing object is the state we wanted anyway — callers log, never fail.
 */
export async function deleteArchive(key: string): Promise<void> {
  if (!storeConfig) return;
  await s3().send(new DeleteObjectCommand({ Bucket: storeConfig.bucket, Key: key }));
}
