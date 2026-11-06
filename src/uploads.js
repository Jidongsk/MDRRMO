const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const config = require('./config');

const uploadDir = path.join(config.root, 'public', 'uploads', 'reports');
const MIME_EXTENSIONS = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, callback) => callback(null, uploadDir),
  filename: (req, file, callback) => {
    const extension = MIME_EXTENSIONS[file.mimetype] || '';
    callback(null, `${crypto.randomBytes(16).toString('hex')}${extension}`);
  },
});

const upload = multer({
  storage,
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

function removeUpload(photoPath) {
  if (!photoPath) return;
  const filename = path.basename(photoPath);
  if (!/^[a-f0-9]{32}\.(?:jpg|png|webp|gif)$/.test(filename)) return;
  try {
    fs.rmSync(path.join(uploadDir, filename), { force: true });
  } catch (error) {
    console.error('Failed to remove uploaded photo:', error.message);
  }
}

function handlePhotoUpload(req, res, next) {
  upload(req, res, (error) => {
    if (error) {
      req.photoError = error.code === 'LIMIT_FILE_SIZE'
        ? 'Photo must be 5 MB or smaller.'
        : error.message || 'Could not upload the photo.';
      if (req.file) removeUpload(`/uploads/reports/${req.file.filename}`);
      return next();
    }

    if (!req.file) return next();

    const header = Buffer.alloc(12);
    let fileDescriptor;
    try {
      fileDescriptor = fs.openSync(req.file.path, 'r');
      const bytesRead = fs.readSync(fileDescriptor, header, 0, header.length, 0);
      const detectedType = detectImageType(header.subarray(0, bytesRead));

      if (!detectedType || detectedType !== req.file.mimetype) {
        removeUpload(`/uploads/reports/${req.file.filename}`);
        req.photoError = 'The uploaded file is not a valid image.';
        return next();
      }

      req.photoPath = `/uploads/reports/${req.file.filename}`;
    } catch (readError) {
      removeUpload(`/uploads/reports/${req.file.filename}`);
      req.photoError = 'Could not read the uploaded photo.';
    } finally {
      if (fileDescriptor !== undefined) {
        try {
          fs.closeSync(fileDescriptor);
        } catch (closeError) {
          console.error('Failed to close uploaded photo:', closeError.message);
        }
      }
    }

    return next();
  });
}

module.exports = { handlePhotoUpload, removeUpload, MAX_PHOTO_BYTES };
