import { v2 as cloudinary } from "cloudinary";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

function hasCloudinaryConfig() {
  return (
    !!process.env.CLOUDINARY_CLOUD_NAME &&
    !!process.env.CLOUDINARY_API_KEY &&
    !!process.env.CLOUDINARY_API_SECRET
  );
}

function configureCloudinary() {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
}

function extensionFromUpload(file) {
  const mime = String(file?.mimetype || "").toLowerCase();
  if (mime === "image/jpeg") return ".jpg";
  if (mime === "image/png") return ".png";
  if (mime === "image/webp") return ".webp";
  if (mime === "image/gif") return ".gif";
  if (mime === "image/svg+xml") return ".svg";

  const fromName = path.extname(String(file?.originalname || "")).toLowerCase();
  if (fromName) return fromName;
  return ".jpg";
}

async function saveLocalFallback(file, req) {
  const uploadsDir = path.join(process.cwd(), "public", "uploads");
  await mkdir(uploadsDir, { recursive: true });

  const filename = `${Date.now()}-${crypto.randomUUID()}${extensionFromUpload(file)}`;
  const filePath = path.join(uploadsDir, filename);
  await writeFile(filePath, file.buffer);

  return {
    url: `${req.protocol}://${req.get("host")}/uploads/local/${filename}`,
    publicId: `local:${filename}`,
    provider: "local",
  };
}

export async function postUploadImage(req, res) {
  if (!hasCloudinaryConfig()) {
    console.error(
      "[uploads] Missing Cloudinary env vars: CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET",
    );
    return res.status(500).json({
      ok: false,
      message: "Image upload is not configured on server",
    });
  }

  if (!req.file || !req.file.buffer) {
    return res.status(400).json({ ok: false, message: "image file is required" });
  }

  configureCloudinary();

  try {
    const result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: "cricket-live-desk",
          resource_type: "image",
        },
        (err, uploaded) => {
          if (err) return reject(err);
          resolve(uploaded);
        },
      );
      stream.end(req.file.buffer);
    });

    return res.json({
      ok: true,
      data: {
        url: result.secure_url,
        publicId: result.public_id,
        provider: "cloudinary",
      },
    });
  } catch (err) {
    console.error("[uploads] cloudinary upload failed", err);
    try {
      const local = await saveLocalFallback(req.file, req);
      console.warn("[uploads] falling back to local file storage");
      return res.json({
        ok: true,
        data: local,
      });
    } catch (fallbackError) {
      console.error("[uploads] local fallback failed", fallbackError);
      return res.status(500).json({
        ok: false,
        message: "Failed to upload image",
      });
    }
  }
}
