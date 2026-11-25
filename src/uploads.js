const crypto = require('crypto');
const multer = require('multer');
const config = require('./config');

const MIME_EXTENSIONS = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const PUBLIC_PREFIX = `${config.supabaseUrl}/storage/v1/object/public/${config.supabaseBucket}/`;
const OBJECT_ENDPOINT = `${config.supabaseUrl}/storage/v1/object/${config.supabaseBucket}`;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PHOTO_BYTES,
    files: 1,
    fields: 20,
    parts: 25,
  },
  fileFilter: (req, file, callback) => {
    if (!MIME_EXTENSIONS[file.mimetype]) {
      const error = new Error('Choose a JPG, PNG, WebP, or GIF image.');
      error.code = 'INVALID_IMAGE_TYPE';
      return callback(error);
    }
    return callback(null, true);
  },
}).single('photo');

function detectImageType(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 8
    && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png';
  }
  if (buffer.length >= 6) {
    const header = buffer.subarray(0, 6).toString('ascii');
    if (header === 'GIF87a' || header === 'GIF89a') return 'image/gif';
  }
  if (
    buffer.length >= 12
    && buffer.subarray(0, 4).toString('ascii') === 'RIFF'
    && buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function photoFilename(photoPath) {
  const filename = String(photoPath).split('/').pop();
  return /^[a-f0-9]{32}\.(?:jpg|png|webp|gif)$/.test(filename) ? filename : null;
}

async function removeUpload(photoPath) {
  const filename = photoFilename(photoPath || '');
  if (!filename) return;
  try {
    await fetch(`${OBJECT_ENDPOINT}/${filename}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${config.supabaseKey}` },
    });
  } catch (error) {
    console.error('Failed to remove uploaded photo:', error.message);
  }
}

function handlePhotoUpload(req, res, next) {
  upload(req, res, async (error) => {
    if (error) {
      req.photoError = error.code === 'LIMIT_FILE_SIZE'
        ? 'Photo must be 5 MB or smaller.'
        : error.message || 'Could not upload the photo.';
      return next();
    }

    if (!req.file) return next();

    const detectedType = detectImageType(req.file.buffer.subarray(0, 12));
    if (!detectedType || detectedType !== req.file.mimetype) {
      req.photoError = 'The uploaded file is not a valid image.';
      return next();
    }

    const filename = `${crypto.randomBytes(16).toString('hex')}${MIME_EXTENSIONS[req.file.mimetype]}`;
    try {
      const response = await fetch(`${OBJECT_ENDPOINT}/${filename}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.supabaseKey}`,
          'Content-Type': req.file.mimetype,
          'x-upsert': 'false',
        },
        body: req.file.buffer,
      });
      if (!response.ok) throw new Error(await response.text());
      req.photoPath = `${PUBLIC_PREFIX}${filename}`;
    } catch (uploadError) {
      console.error('Photo upload failed:', uploadError.message);
      req.photoError = 'Could not upload the photo. Please try again.';
    }

    return next();
  });
}

module.exports = { handlePhotoUpload, removeUpload, MAX_PHOTO_BYTES };
