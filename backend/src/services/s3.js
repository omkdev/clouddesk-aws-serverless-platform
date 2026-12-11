const { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { config } = require('../config');
const { ALLOWED_ATTACHMENT_TYPES, ATTACHMENT_MAX_SIZE } = require('../utils/constants');

const s3Client = new S3Client({ region: config.aws.region });

const validateAttachment = (fileName, contentType, fileSize) => {
  if (!ALLOWED_ATTACHMENT_TYPES.includes(contentType)) {
    return { valid: false, error: 'File type not allowed' };
  }
  if (fileSize > ATTACHMENT_MAX_SIZE) {
    return { valid: false, error: 'File size exceeds 10MB limit' };
  }
  return { valid: true };
};

const generatePresignedUploadUrl = async (ticketId, fileName, contentType, userId) => {
  const validation = validateAttachment(fileName, contentType, 0);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  const key = `tickets/${ticketId}/${userId}/${Date.now()}-${fileName}`;
  const command = new PutObjectCommand({
    Bucket: config.s3.attachmentsBucket,
    Key: key,
    ContentType: contentType,
  });

  const url = await getSignedUrl(s3Client, command, { expiresIn: config.s3.presignedUrlExpiry });
  return { url, key, expiresIn: config.s3.presignedUrlExpiry };
};

const generatePresignedDownloadUrl = async (key) => {
  const command = new GetObjectCommand({
    Bucket: config.s3.attachmentsBucket,
    Key: key,
  });
  const url = await getSignedUrl(s3Client, command, { expiresIn: config.s3.presignedUrlExpiry });
  return { url, expiresIn: config.s3.presignedUrlExpiry };
};

const deleteAttachment = async (key) => {
  const command = new DeleteObjectCommand({
    Bucket: config.s3.attachmentsBucket,
    Key: key,
  });
  await s3Client.send(command);
  return true;
};

module.exports = {
  validateAttachment,
  generatePresignedUploadUrl,
  generatePresignedDownloadUrl,
  deleteAttachment,
};