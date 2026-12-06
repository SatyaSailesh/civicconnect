const multer = require("multer");
const cloudinary = require("cloudinary").v2;
const { createCloudinaryStorage } = require("../services/cloudinaryStorage");

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const storage = createCloudinaryStorage(cloudinary);

const uploadsEnabled = ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"]
  .every(name => Boolean(process.env[name]?.trim()));

const upload = multer({
  fileFilter(req, file, callback) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.mimetype))
      return callback(Object.assign(new Error("Use JPEG, PNG or WebP images."), { status: 400 }));
    callback(null, true);
  },
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 2 },
});

async function uploadComplaintImages(files = []) {
  if (!files.length) return [];
  if (!uploadsEnabled) throw Object.assign(new Error("Image uploads are unavailable because storage is not configured."), { status: 503 });
  const uploaded = [];
  try {
    for (const file of files) uploaded.push(await storage.uploadBuffer(file.buffer, file.mimetype));
    return uploaded;
  } catch (error) {
    await storage.removeUploaded(uploaded);
    throw error;
  }
}

module.exports = upload;
module.exports.uploadComplaintImages = uploadComplaintImages;
module.exports.uploadsEnabled = uploadsEnabled;
