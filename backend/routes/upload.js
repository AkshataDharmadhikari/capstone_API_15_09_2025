import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import pdfParse from 'pdf-parse';
import authMiddleware from '../middleware/auth.js';
import User from '../models/User.js';
import Chunk from '../models/Chunk.js';

const router = express.Router();

// Multer storage config
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const userId = String(req.user.id);
    const uploadPath = path.join(process.cwd(), 'uploads', userId);
    if (!fs.existsSync(uploadPath)) {
      fs.mkdirSync(uploadPath, { recursive: true });
    }
    cb(null, uploadPath);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    const base = path.basename(file.originalname, ext).replace(/\s+/g, '_');
    const filename = `${Date.now()}-${base}${ext}`;
    cb(null, filename);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB max
  fileFilter: (req, file, cb) => {
    if (file.mimetype !== 'application/pdf') {
      return cb(new Error('Only PDF files are allowed'), false);
    }
    cb(null, true);
  }
});

// Helper: extract text from PDF buffer
async function extractTextFromPdfBuffer(buffer) {
  const data = await pdfParse(buffer);
  return data.text;
}

// Helper: chunk text into ~2000 char pieces
function chunkText(text, maxChunkSize = 2000) {
  const chunks = [];
  let start = 0;
  while (start < text.length) {
    chunks.push(text.slice(start, start + maxChunkSize));
    start += maxChunkSize;
  }
  return chunks;
}

router.post('/', authMiddleware, upload.array('files', 20), async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ message: 'No files uploaded or only non-PDF files were sent' });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    for (const f of req.files) {
      try {
        const fileBuffer = await fs.promises.readFile(f.path);
        const hash = crypto.createHash('sha256').update(fileBuffer).digest('hex');
    
        // Check for duplicate by hash within this user's documents
        const existingDoc = user.documents.find(doc => doc.hash === hash);
        if (existingDoc) {
          await fs.promises.unlink(f.path);
          console.log(`Duplicate file detected, skipping upload: ${f.originalname}`);
          continue;
        }
    
        const webPath = `/uploads/${req.user.id}/${f.filename}`;
    
        // Add document metadata to user
        user.documents.push({
          originalName: f.originalname,
          filename: f.filename,
          path: webPath,
          size: f.size,
          uploadedAt: new Date(),
          hash: hash
        });
    
        await user.save();
    
        // Get the last added document (the one just pushed)
        const doc = user.documents[user.documents.length - 1];
        if (!doc || !doc._id) {
          console.error('Document _id not found after saving user document');
          await fs.promises.unlink(f.path);
          continue;
        }
    
        // Extract text and chunk
        const text = await extractTextFromPdfBuffer(fileBuffer);
        if (!text || text.trim().length === 0) {
          console.warn(`No text extracted from PDF: ${f.originalname}`);
          continue;
        }
    
        const chunks = chunkText(text);
    
        const chunkDocs = chunks.map((chunkText, idx) => ({
          userId: user._id,
          documentId: doc._id,
          chunkIndex: idx,
          text: chunkText
        }));
    
        await Chunk.insertMany(chunkDocs);
        console.log(`Inserted ${chunkDocs.length} chunks for document ${doc._id} (${f.originalname})`);
      } catch (fileErr) {
        console.error(`Error processing file ${f.originalname}:`, fileErr);
        try {
          await fs.promises.unlink(f.path);
        } catch {}
      }
    }
    

    return res.json({ message: 'Files uploaded', documents: user.documents });
  } catch (err) {
    console.error('Upload error:', err);
    return res.status(500).json({ message: 'Server error', error: err.message });
  }
});

router.get('/', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: 'User not found' });
    res.json({ documents: user.documents });
  } catch (err) {
    console.error('Get documents error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

export default router;
