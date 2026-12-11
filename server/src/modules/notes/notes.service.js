const { Note } = require('./note.model');
const { NoteChunk } = require('./noteChunk.model');
const { isValidObjectId } = require('../../config/db');
const { AppError } = require('../../middleware/errorHandler');
const { extractNoteContent, buildNoteChunks } = require('./textExtractor');

function assertValidNoteId(id) {
  if (!isValidObjectId(id)) {
    throw new AppError(400, 'INVALID_ID', 'Invalid note ID format.');
  }
}

function validateTitleAndSubject({ title, subject }, { partial = false } = {}) {
  const result = {};

  if (!partial || title !== undefined) {
    const trimmedTitle = String(title ?? '').trim();
    if (!trimmedTitle) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Note title is required.');
    }
    if (trimmedTitle.length > 200) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Note title must be 200 characters or fewer.');
    }
    result.title = trimmedTitle;
  }

  if (!partial || subject !== undefined) {
    const trimmedSubject = String(subject ?? '').trim();
    if (!trimmedSubject) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Note subject is required.');
    }
    if (trimmedSubject.length > 100) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Note subject must be 100 characters or fewer.');
    }
    result.subject = trimmedSubject;
  }

  return result;
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function createNotesService({
  NoteModel = Note,
  NoteChunkModel = NoteChunk,
  indexer = null,
} = {}) {
  async function runIndexing(note, chunks) {
    if (!indexer) {
      return note;
    }

    note.indexingStatus = 'processing';
    note.indexingError = null;
    await note.save();

    try {
      await indexer.indexNote(note, chunks);
      note.indexingStatus = 'ready';
      note.indexingError = null;
      await note.save();
    } catch (err) {
      note.indexingStatus = 'failed';
      note.indexingError = err && err.message ? err.message : 'Indexing failed.';
      await note.save();
    }

    return note;
  }

  async function createNote({ title, subject, content, file }) {
    const meta = validateTitleAndSubject({ title, subject });
    const extracted = await extractNoteContent({ file, content });

    const note = new NoteModel({
      workspaceId: 'shared-demo',
      title: meta.title,
      subject: meta.subject,
      sourceType: extracted.sourceType,
      originalFilename: extracted.originalFilename,
      content: extracted.content,
      currentVersion: 1,
      indexingStatus: indexer ? 'processing' : 'pending',
      indexingError: null,
      chunkCount: 0,
    });

    const chunks = buildNoteChunks({
      noteId: String(note._id),
      version: 1,
      sourceType: extracted.sourceType,
      content: extracted.content,
      pages: extracted.pages,
    });

    note.chunkCount = chunks.length;
    await note.save();
    if (chunks.length > 0) {
      await NoteChunkModel.insertMany(chunks);
    }

    await runIndexing(note, chunks);

    return { note, chunks };
  }

  async function listNotes({ subject, search } = {}) {
    const query = { workspaceId: 'shared-demo' };

    if (subject && String(subject).trim()) {
      query.subject = new RegExp(`^${escapeRegex(String(subject).trim())}$`, 'i');
    }

    if (search && String(search).trim()) {
      query.title = new RegExp(escapeRegex(String(search).trim()), 'i');
    }

    return NoteModel.find(query).sort({ updatedAt: -1 });
  }

  async function getNoteById(id) {
    assertValidNoteId(id);
    const note = await NoteModel.findById(id);
    if (!note) {
      throw new AppError(404, 'NOTE_NOT_FOUND', 'Note not found.');
    }

    const chunks = await NoteChunkModel.find({
      noteId: note._id,
      version: note.currentVersion,
    }).sort({ chunkIndex: 1 });

    return { note, chunks };
  }

  async function updateNote(id, { title, subject, content, file }) {
    assertValidNoteId(id);
    const note = await NoteModel.findById(id);
    if (!note) {
      throw new AppError(404, 'NOTE_NOT_FOUND', 'Note not found.');
    }

    const meta = validateTitleAndSubject({ title, subject }, { partial: true });
    if (meta.title !== undefined) {
      note.title = meta.title;
    }
    if (meta.subject !== undefined) {
      note.subject = meta.subject;
    }

    const hasNewFile = Boolean(file);
    const normalizedIncomingContent =
      content !== undefined && content !== null ? String(content).replace(/\r\n/g, '\n').trim() : null;
    const hasContentChange =
      hasNewFile || (normalizedIncomingContent !== null && normalizedIncomingContent !== note.content);

    if (!hasContentChange) {
      await note.save();
      const chunks = await NoteChunkModel.find({
        noteId: note._id,
        version: note.currentVersion,
      }).sort({ chunkIndex: 1 });
      return { note, chunks, reindexed: false };
    }

    const extracted = await extractNoteContent({ file, content });
    const nextVersion = note.currentVersion + 1;

    const newChunks = buildNoteChunks({
      noteId: String(note._id),
      version: nextVersion,
      sourceType: extracted.sourceType,
      content: extracted.content,
      pages: extracted.pages,
    });

    // Remove old version chunks so outdated versions are excluded from retrieval.
    await NoteChunkModel.deleteMany({ noteId: note._id });
    if (newChunks.length > 0) {
      await NoteChunkModel.insertMany(newChunks);
    }

    note.sourceType = extracted.sourceType;
    note.originalFilename = extracted.originalFilename;
    note.content = extracted.content;
    note.currentVersion = nextVersion;
    note.chunkCount = newChunks.length;
    note.indexingStatus = indexer ? 'processing' : 'pending';
    note.indexingError = null;
    await note.save();

    if (indexer && typeof indexer.deleteNoteVectors === 'function') {
      await indexer.deleteNoteVectors(String(note._id)).catch(() => {});
    }

    await runIndexing(note, newChunks);

    return { note, chunks: newChunks, reindexed: true };
  }

  async function retryIndexing(id) {
    assertValidNoteId(id);
    const note = await NoteModel.findById(id);
    if (!note) {
      throw new AppError(404, 'NOTE_NOT_FOUND', 'Note not found.');
    }

    const chunks = await NoteChunkModel.find({
      noteId: note._id,
      version: note.currentVersion,
    }).sort({ chunkIndex: 1 });

    if (chunks.length === 0) {
      throw new AppError(400, 'NO_CHUNKS_TO_INDEX', 'This note has no passages available to index.');
    }

    await runIndexing(note, chunks);
    return { note, chunks };
  }

  async function deleteNote(id) {
    assertValidNoteId(id);
    const note = await NoteModel.findById(id);
    if (!note) {
      throw new AppError(404, 'NOTE_NOT_FOUND', 'Note not found.');
    }

    await NoteChunkModel.deleteMany({ noteId: note._id });
    await NoteModel.deleteOne({ _id: note._id });

    if (indexer && typeof indexer.deleteNoteVectors === 'function') {
      await indexer.deleteNoteVectors(String(note._id)).catch(() => {});
    }

    return { deleted: true, id: String(note._id) };
  }

  return {
    createNote,
    listNotes,
    getNoteById,
    updateNote,
    retryIndexing,
    deleteNote,
  };
}

module.exports = {
  createNotesService,
  assertValidNoteId,
};
