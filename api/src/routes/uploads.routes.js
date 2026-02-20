import express from "express";
import multer from "multer";
import { postUploadImage } from "../controllers/uploads.controller.js";

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
});

router.post("/image", upload.single("file"), postUploadImage);

export default router;

