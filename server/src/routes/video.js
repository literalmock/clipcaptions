import express from 'express';
import { protect } from '../middleware/auth.js';
import {
  getUploadSignature,
  abortR2MultipartUpload,
  completeR2MultipartUpload,
  createR2MultipartUpload,
  getR2MultipartPartUrl,
  registerVideo,
  uploadLocalVideo,
  listVideos,
  getVideoStatus,
  getWaveform,
  streamVideoSource,
  retranscribeVideo,
  deleteVideo,
  getTranscriptionProviders,
  regroupCaptions,
} from '../controllers/videoController.js';
import { saveSubtitles, renderVideo } from '../controllers/subtitleController.js';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { requireBetaAccess, checkVideoLimit, checkExportLimit, checkStorageLimit, checkTranscriptionAllowance, checkProjectLimit, checkFileSize } from '../middleware/betaLimits.js';

const router = express.Router();

const uploadsDir = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: uploadsDir,
  filename: (req, file, cb) => {
    cb(null, `${Date.now()}-${file.originalname}`);
  },
});
const upload = multer({ storage });

// ── Transcription provider listing (public-ish — no sensitive data) ──
router.get('/transcription/providers', protect, getTranscriptionProviders);

router.get('/upload-signature', protect, requireBetaAccess, checkVideoLimit, checkProjectLimit, checkFileSize, checkTranscriptionAllowance, checkStorageLimit, getUploadSignature);
router.post('/r2/multipart/create', protect, requireBetaAccess, checkVideoLimit, checkProjectLimit, checkFileSize, checkTranscriptionAllowance, checkStorageLimit, createR2MultipartUpload);
router.post('/r2/multipart/part-url', protect, requireBetaAccess, checkVideoLimit, checkStorageLimit, getR2MultipartPartUrl);
router.post('/r2/multipart/complete', protect, requireBetaAccess, checkVideoLimit, checkProjectLimit, checkFileSize, checkTranscriptionAllowance, checkStorageLimit, completeR2MultipartUpload);
router.post('/r2/multipart/abort', protect, abortR2MultipartUpload);
router.post('/register', protect, requireBetaAccess, checkVideoLimit, checkProjectLimit, checkFileSize, checkTranscriptionAllowance, checkStorageLimit, registerVideo);
router.post('/upload-local', protect, upload.single('file'), requireBetaAccess, checkVideoLimit, checkProjectLimit, checkFileSize, checkTranscriptionAllowance, checkStorageLimit, uploadLocalVideo);
router.get('/list', protect, listVideos);
router.get('/status/:id', protect, getVideoStatus);
router.get('/source/:id', streamVideoSource); // Made public to allow cross-origin streaming without auth headers
router.delete('/:id', protect, deleteVideo);
router.post('/:id/retranscribe', protect, requireBetaAccess, retranscribeVideo);
router.post('/:id/regroup', protect, regroupCaptions);
router.get('/:id/waveform', protect, getWaveform);

// Subtitle actions
router.post('/save-subtitles', protect, saveSubtitles);
router.post('/render', protect, requireBetaAccess, checkExportLimit, renderVideo);

export default router;
