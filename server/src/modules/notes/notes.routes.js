const express = require('express');
const multer = require('multer');

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
  },
});

function createNotesRouter(notesService) {
  const router = express.Router();

  router.get('/', async (req, res, next) => {
    try {
      const notes = await notesService.listNotes({
        subject: req.query.subject,
        search: req.query.search,
      });
      res.status(200).json({ notes });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', upload.single('file'), async (req, res, next) => {
    try {
      const { title, subject, content } = req.body || {};
      const result = await notesService.createNote({
        title,
        subject,
        content,
        file: req.file || null,
      });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const result = await notesService.getNoteById(req.params.id);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', upload.single('file'), async (req, res, next) => {
    try {
      const { title, subject, content } = req.body || {};
      const result = await notesService.updateNote(req.params.id, {
        title,
        subject,
        content,
        file: req.file || null,
      });
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.put('/:id', upload.single('file'), async (req, res, next) => {
    try {
      const { title, subject, content } = req.body || {};
      const result = await notesService.updateNote(req.params.id, {
        title,
        subject,
        content,
        file: req.file || null,
      });
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/retry-index', async (req, res, next) => {
    try {
      const result = await notesService.retryIndexing(req.params.id);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', async (req, res, next) => {
    try {
      const result = await notesService.deleteNote(req.params.id);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = {
  createNotesRouter,
  MAX_UPLOAD_BYTES,
};
