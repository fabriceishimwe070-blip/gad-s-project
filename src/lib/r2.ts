/**
 * Cloudflare R2 (S3-compatible) server helpers.
 * Secrets stay on the server. Clients receive presigned URLs only.
 */
import { S3Client, CreateMultipartUploadCommand, UploadPartCommand, CompleteMultipartUploadCommand, AbortMultipartUploadCommand, PutObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export type R2Config = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  endpoint: string;
  publicUrl: string;
};

function env(name: string): string {
  return (process.env[name] || "").trim();
}

export function r2Config(): R2Config | null {
  const accountId = env("CLOUDFLARE_ACCOUNT_ID");
  const accessKeyId = env("R2_ACCESS_KEY_ID");
  const secretAccessKey = env("R2_SECRET_ACCESS_KEY");
  const bucket = env("R2_BUCKET_NAME");
  const endpoint = env("R2_ENDPOINT") || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : "");
  const publicUrl = env("R2_PUBLIC_URL").replace(/\/+$/, "");
  // R2_PUBLIC_URL is required so stored media URLs are actually playable.
  if (!accessKeyId || !secretAccessKey || !bucket || !endpoint || !publicUrl) return null;
  return { accountId, accessKeyId, secretAccessKey, bucket, endpoint, publicUrl };
}

export function r2Enabled(): boolean {
  return Boolean(r2Config());
}

let _client: S3Client | null = null;
let _clientKey = "";
function client(): S3Client {
  const cfg = r2Config();
  if (!cfg) throw new Error("Cloudflare R2 is not configured.");
  const key = `${cfg.endpoint}|${cfg.bucket}|${cfg.accessKeyId}`;
  if (_client && _clientKey === key) return _client;
  _client = new S3Client({
    region: "auto",
    endpoint: cfg.endpoint,
    credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
    forcePathStyle: true,
  });
  _clientKey = key;
  return _client;
}

export function r2PublicUrl(key: string): string {
  const cfg = r2Config();
  if (!cfg) throw new Error("Cloudflare R2 is not configured.");
  const clean = key.replace(/^\/+/, "");
  if (cfg.publicUrl) return `${cfg.publicUrl}/${clean}`;
  // Fallback: endpoint-style URL (may not be publicly accessible depending on bucket settings)
  return `${cfg.endpoint.replace(/\/+$/, "")}/${cfg.bucket}/${clean}`;
}

const SAFE_NAME = /[^a-zA-Z0-9._-]/g;
export function r2Key(folder: string, name: string): string {
  const base = (name.split(/[/\\]/).pop() || "file").replace(SAFE_NAME, "-").slice(-80) || "file";
  return `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}-${base}`;
}

export async function r2PresignPut(key: string, contentType: string): Promise<{ url: string; key: string; publicUrl: string }> {
  const cfg = r2Config();
  if (!cfg) throw new Error("Cloudflare R2 is not configured.");
  const cmd = new PutObjectCommand({ Bucket: cfg.bucket, Key: key, ContentType: contentType || "application/octet-stream" });
  const url = await getSignedUrl(client(), cmd, { expiresIn: 60 * 60 }); // 1 hour
  return { url, key, publicUrl: r2PublicUrl(key) };
}

export async function r2CreateMultipart(key: string, contentType: string): Promise<{ uploadId: string; key: string }> {
  const cfg = r2Config();
  if (!cfg) throw new Error("Cloudflare R2 is not configured.");
  const res = await client().send(new CreateMultipartUploadCommand({
    Bucket: cfg.bucket,
    Key: key,
    ContentType: contentType || "application/octet-stream",
  }));
  if (!res.UploadId) throw new Error("R2 did not return an upload id.");
  return { uploadId: res.UploadId, key };
}

export async function r2SignPart(key: string, uploadId: string, partNumber: number): Promise<string> {
  const cfg = r2Config();
  if (!cfg) throw new Error("Cloudflare R2 is not configured.");
  const cmd = new UploadPartCommand({ Bucket: cfg.bucket, Key: key, UploadId: uploadId, PartNumber: partNumber });
  return getSignedUrl(client(), cmd, { expiresIn: 60 * 60 });
}

export async function r2CompleteMultipart(key: string, uploadId: string, parts: Array<{ ETag: string; PartNumber: number }>): Promise<{ url: string; key: string }> {
  const cfg = r2Config();
  if (!cfg) throw new Error("Cloudflare R2 is not configured.");
  await client().send(new CompleteMultipartUploadCommand({
    Bucket: cfg.bucket,
    Key: key,
    UploadId: uploadId,
    MultipartUpload: { Parts: parts.sort((a, b) => a.PartNumber - b.PartNumber) },
  }));
  return { url: r2PublicUrl(key), key };
}

export async function r2AbortMultipart(key: string, uploadId: string): Promise<void> {
  const cfg = r2Config();
  if (!cfg) return;
  await client().send(new AbortMultipartUploadCommand({ Bucket: cfg.bucket, Key: key, UploadId: uploadId }));
}

export async function r2Head(key: string): Promise<boolean> {
  const cfg = r2Config();
  if (!cfg) return false;
  try {
    await client().send(new HeadObjectCommand({ Bucket: cfg.bucket, Key: key }));
    return true;
  } catch {
    return false;
  }
}
