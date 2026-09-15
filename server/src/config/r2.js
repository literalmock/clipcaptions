import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import fs from 'fs';
import path from 'path';

const requiredEnv = [
  'R2_ACCOUNT_ID',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_BUCKET_NAME',
  'R2_PUBLIC_BASE_URL',
];

const missingEnv = requiredEnv.filter((name) => !process.env[name]);

const r2Enabled = missingEnv.length === 0;

const normalizeBaseUrl = (value) => String(value || '').replace(/\/+$/, '');
const sanitizeBaseName = (value) => String(value || 'video').replace(/[^a-zA-Z0-9_-]/g, '-');
const buildOriginalKey = (originalName) => {
  const ext = path.extname(originalName || '') || '.mp4';
  const base = sanitizeBaseName(path.basename(originalName || 'video', ext));
  return `originals/${Date.now()}-${base}${ext}`;
};

const r2Client = r2Enabled
  ? new S3Client({
      region: 'auto',
      endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: process.env.R2_ACCESS_KEY_ID,
        secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
      },
    })
  : null;

const publicBaseUrl = normalizeBaseUrl(process.env.R2_PUBLIC_BASE_URL);

export const isR2Url = (value) => Boolean(publicBaseUrl) && String(value || '').startsWith(publicBaseUrl);

const ensureR2Configured = () => {
  if (!r2Enabled) {
    throw new Error(`Cloudflare R2 is not configured. Missing env: ${missingEnv.join(', ')}`);
  }
};

export const uploadOriginalToR2 = async ({ filePath, originalName, mimeType }) => {
  ensureR2Configured();

  const key = buildOriginalKey(originalName || filePath);

  const uploader = new Upload({
    client: r2Client,
    params: {
      Bucket: process.env.R2_BUCKET_NAME,
      Key: key,
      Body: fs.createReadStream(filePath),
      ContentType: mimeType || 'video/mp4',
    },
    partSize: 5 * 1024 * 1024, // 5 MB per chunk
    queueSize: 4, // 4 concurrent uploads
  });

  await uploader.done();

  return {
    key,
    url: `${publicBaseUrl}/${key}`,
  };
};

export const createOriginalMultipartUpload = async ({ originalName, mimeType }) => {
  ensureR2Configured();

  const key = buildOriginalKey(originalName);
  const result = await r2Client.send(new CreateMultipartUploadCommand({
    Bucket: process.env.R2_BUCKET_NAME,
    Key: key,
    ContentType: mimeType || 'video/mp4',
  }));

  return {
    key,
    uploadId: result.UploadId,
    url: `${publicBaseUrl}/${key}`,
  };
};

export const getOriginalUploadPartUrl = async ({ key, uploadId, partNumber }) => {
  ensureR2Configured();

  if (!String(key || '').startsWith('originals/')) {
    throw new Error('Invalid R2 key for original upload');
  }

  const command = new UploadPartCommand({
    Bucket: process.env.R2_BUCKET_NAME,
    Key: key,
    UploadId: uploadId,
    PartNumber: partNumber,
  });

  return getSignedUrl(r2Client, command, { expiresIn: 60 * 15 });
};

export const completeOriginalMultipartUpload = async ({ key, uploadId, parts }) => {
  ensureR2Configured();

  if (!String(key || '').startsWith('originals/')) {
    throw new Error('Invalid R2 key for original upload');
  }

  const normalizedParts = [...parts]
    .map((part) => ({
      PartNumber: Number(part.partNumber || part.PartNumber),
      ETag: part.etag || part.ETag,
    }))
    .sort((a, b) => a.PartNumber - b.PartNumber);

  if (
    normalizedParts.length === 0 ||
    normalizedParts.some((part) => !Number.isInteger(part.PartNumber) || part.PartNumber < 1 || !part.ETag)
  ) {
    throw new Error('Invalid multipart upload parts');
  }

  const result = await r2Client.send(new CompleteMultipartUploadCommand({
    Bucket: process.env.R2_BUCKET_NAME,
    Key: key,
    UploadId: uploadId,
    MultipartUpload: { Parts: normalizedParts },
  }));

  return {
    key,
    etag: result.ETag,
    url: `${publicBaseUrl}/${key}`,
  };
};

export const abortOriginalMultipartUpload = async ({ key, uploadId }) => {
  ensureR2Configured();

  if (!String(key || '').startsWith('originals/')) return;
  if (!uploadId) return;

  await r2Client.send(new AbortMultipartUploadCommand({
    Bucket: process.env.R2_BUCKET_NAME,
    Key: key,
    UploadId: uploadId,
  }));
};

export const deleteFromR2 = async (key) => {
  ensureR2Configured();
  if (!key) return;

  await r2Client.send(new DeleteObjectCommand({
    Bucket: process.env.R2_BUCKET_NAME,
    Key: key,
  }));
};
