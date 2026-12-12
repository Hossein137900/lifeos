import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, unlink } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { join, resolve, sep } from "node:path";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

export interface StorageAdapter {
  put(ownerId: string, key: string, body: Readable, contentType: string): Promise<void>;
  get(ownerId: string, key: string, range?: { start: number; end: number }): Promise<Readable>;
  delete(ownerId: string, key: string): Promise<void>;
}

function safeKey(ownerId: string, key: string): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(ownerId) || !/^[a-zA-Z0-9_-]+$/.test(key)) throw new Error("INVALID_STORAGE_KEY");
  return `${ownerId}/${key}`;
}

export class LocalPrivateStorage implements StorageAdapter {
  private readonly root: string;
  constructor(root = process.env.PRIVATE_STORAGE_DIR || join(process.cwd(), ".data", "files")) {
    this.root = resolve(/* turbopackIgnore: true */ root);
    const publicRoot = resolve(process.cwd(), "public");
    if (this.root === publicRoot || this.root.startsWith(publicRoot + sep)) throw new Error("Storage must be outside public");
  }
  private path(ownerId: string, key: string) { return join(this.root, safeKey(ownerId, key)); }
  async put(ownerId: string, key: string, body: Readable): Promise<void> {
    const path = this.path(ownerId, key);
    await mkdir(join(this.root, ownerId), { recursive: true });
    await pipeline(body, createWriteStream(path, { flags: "wx" }));
  }
  async get(ownerId: string, key: string, range?: { start: number; end: number }): Promise<Readable> {
    return createReadStream(this.path(ownerId, key), range);
  }
  async delete(ownerId: string, key: string): Promise<void> { await unlink(this.path(ownerId, key)); }
}

export class S3PrivateStorage implements StorageAdapter {
  private readonly client: S3Client;
  private readonly bucket: string;
  constructor() {
    const endpoint = process.env.S3_ENDPOINT;
    const bucket = process.env.S3_BUCKET;
    const accessKey = process.env.S3_ACCESS_KEY || process.env.S3_ACCESS_KEY_ID;
    const secretKey = process.env.S3_SECRET_KEY || process.env.S3_SECRET_ACCESS_KEY;
    if (!endpoint || !bucket || !accessKey || !secretKey) throw new Error("S3 storage is not configured");
    this.bucket = bucket;
    this.client = new S3Client({ endpoint, region: process.env.S3_REGION || "us-east-1", forcePathStyle: true,
      credentials: { accessKeyId: accessKey, secretAccessKey: secretKey } });
  }
  async put(ownerId: string, key: string, body: Readable, contentType: string): Promise<void> {
    const chunks: Buffer[] = [];
    let length = 0;
    for await (const chunk of body) {
      const buffer = Buffer.from(chunk);
      length += buffer.length;
      if (length > 25 * 1024 * 1024) throw new Error("S3_UPLOAD_TOO_LARGE");
      chunks.push(buffer);
    }
    const payload = Buffer.concat(chunks);
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: safeKey(ownerId, key),
      Body: payload, ContentLength: payload.length, ContentType: contentType }));
  }
  async get(ownerId: string, key: string, range?: { start: number; end: number }): Promise<Readable> {
    const response = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: safeKey(ownerId, key),
      Range: range ? `bytes=${range.start}-${range.end}` : undefined }));
    if (!response.Body) throw new Error("STORAGE_OBJECT_MISSING");
    return response.Body as Readable;
  }
  async delete(ownerId: string, key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: safeKey(ownerId, key) }));
  }
}

export function storageAdapter(): StorageAdapter {
  return process.env.STORAGE_DRIVER === "s3" ? new S3PrivateStorage() : new LocalPrivateStorage();
}
