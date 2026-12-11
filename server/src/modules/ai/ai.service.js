const { Note } = require('../notes/note.model');
const { NoteChunk } = require('../notes/noteChunk.model');
const { assertValidNoteId } = require('../notes/notes.service');
const { AppError } = require('../../middleware/errorHandler');

function createAiService({
  NoteModel = Note,
  NoteChunkModel = NoteChunk,
  pineconeAdapter,
  groqAdapter,
} = {}) {
  async function askNote(noteId, question) {
    assertValidNoteId(noteId);

    const trimmedQuestion = String(question ?? '').trim();
    if (!trimmedQuestion) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Question cannot be empty.');
    }
    if (trimmedQuestion.length > 1000) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Question must be 1000 characters or fewer.');
    }

    const note = await NoteModel.findById(noteId);
    if (!note) {
      throw new AppError(404, 'NOTE_NOT_FOUND', 'Note not found.');
    }

    if (note.indexingStatus === 'failed') {
      throw new AppError(
        409,
        'NOTE_INDEXING_FAILED',
        'Note indexing failed. Please retry indexing before asking questions.'
      );
    }
    if (note.indexingStatus !== 'ready') {
      throw new AppError(
        409,
        'NOTE_NOT_READY',
        'Note is not indexed yet. Please wait for indexing to complete.'
      );
    }

    const hits = await pineconeAdapter.searchNotePassages({
      noteId: String(note._id),
      version: note.currentVersion,
      query: trimmedQuestion,
      topK: 5,
    });

    if (!Array.isArray(hits) || hits.length === 0) {
      return {
        status: 'insufficient_evidence',
        answer: 'The selected note does not contain enough information to answer this question.',
        citations: [],
      };
    }

    const hitIds = hits.map((h) => h.chunkId).filter(Boolean);
    const chunks = await NoteChunkModel.find({
      noteId: note._id,
      version: note.currentVersion,
      chunkId: { $in: hitIds },
    });

    if (!Array.isArray(chunks) || chunks.length === 0) {
      return {
        status: 'insufficient_evidence',
        answer: 'The selected note does not contain enough information to answer this question.',
        citations: [],
      };
    }

    const chunkMap = new Map(chunks.map((c) => [c.chunkId, c]));
    const orderedChunks = hitIds.map((id) => chunkMap.get(id)).filter(Boolean);

    const modelOutput = await groqAdapter.answerQuestion({
      question: trimmedQuestion,
      passages: orderedChunks,
    });

    if (
      !modelOutput ||
      typeof modelOutput !== 'object' ||
      typeof modelOutput.answer !== 'string' ||
      (modelOutput.status !== 'answered' && modelOutput.status !== 'insufficient_evidence')
    ) {
      throw new AppError(
        503,
        'AI_MALFORMED_RESPONSE',
        'AI provider returned an invalid answer format. Please try again.',
        { retryable: true }
      );
    }

    if (modelOutput.status === 'insufficient_evidence') {
      return {
        status: 'insufficient_evidence',
        answer:
          modelOutput.answer.trim() ||
          'The selected note does not contain enough information to answer this question.',
        citations: [],
      };
    }

    const requestedIds = Array.isArray(modelOutput.citationIds) ? modelOutput.citationIds : [];
    const seen = new Set();
    const validCitations = [];

    for (const id of requestedIds) {
      const key = String(id || '').trim();
      if (!key || seen.has(key)) continue;
      const chunk = chunkMap.get(key);
      if (chunk) {
        seen.add(key);
        validCitations.push({
          chunkId: chunk.chunkId,
          locationLabel: chunk.locationLabel,
          pageNumber: chunk.pageNumber,
          sectionNumber: chunk.sectionNumber,
          snippet: chunk.text.length > 220 ? `${chunk.text.slice(0, 217)}...` : chunk.text,
          text: chunk.text,
        });
      }
    }

    if (validCitations.length === 0) {
      return {
        status: 'insufficient_evidence',
        answer:
          'The selected note does not contain a verifiable supporting passage for this question.',
        citations: [],
      };
    }

    return {
      status: 'answered',
      answer: modelOutput.answer.trim(),
      citations: validCitations,
    };
  }

  return {
    askNote,
  };
}

module.exports = {
  createAiService,
};
