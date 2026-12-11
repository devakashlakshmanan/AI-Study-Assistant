const { Pinecone } = require('@pinecone-database/pinecone');
const { AppError } = require('../middleware/errorHandler');

const DEFAULT_BATCH_SIZE = 96;

function createPineconeAdapter({
  apiKey,
  indexName,
  namespace = 'demo-workspace',
  clientFactory = null,
} = {}) {
  let cachedIndex = null;

  function getIndex() {
    if (!apiKey || !indexName) {
      throw new AppError(
        503,
        'AI_PROVIDER_UNAVAILABLE',
        'Pinecone is not configured on the server.',
        { retryable: true }
      );
    }

    if (!cachedIndex) {
      const pc = clientFactory ? clientFactory(apiKey) : new Pinecone({ apiKey });
      cachedIndex = pc.index({ name: indexName, namespace });
    }
    return cachedIndex;
  }

  async function indexNote(note, chunks) {
    if (!Array.isArray(chunks) || chunks.length === 0) {
      return { upsertedCount: 0 };
    }

    const index = getIndex();
    const noteId = String(note._id);
    const version = Number(note.currentVersion);

    const records = chunks.map((chunk) => ({
      _id: chunk.chunkId,
      chunk_text: chunk.text,
      noteId,
      version,
      locationLabel: chunk.locationLabel,
    }));

    for (let i = 0; i < records.length; i += DEFAULT_BATCH_SIZE) {
      const batch = records.slice(i, i + DEFAULT_BATCH_SIZE);
      if (index.documents && typeof index.documents.upsert === 'function') {
        await index.documents.upsert({ documents: batch });
      } else {
        await index.upsertRecords({ records: batch });
      }
    }

    return { upsertedCount: records.length };
  }

  async function searchNotePassages({ noteId, version, query, topK = 5 }) {
    try {
      const index = getIndex();

      if (index.documents && typeof index.documents.search === 'function') {
        const response = await index.documents.search({
          scoreBy: [{ type: 'embed', field: 'chunk_text', query: String(query) }],
          topK,
          filter: {
            noteId: { $eq: String(noteId) },
            version: { $eq: Number(version) },
          },
          includeFields: ['chunk_text', 'noteId', 'version', 'locationLabel'],
        });

        const matches = response?.matches || [];
        return matches.map((match) => ({
          chunkId: match._id || match.id,
          score: typeof match.score === 'number' ? match.score : 0,
          locationLabel: match.fields?.locationLabel || match.document?.locationLabel || null,
        }));
      }

      const response = await index.searchRecords({
        query: {
          inputs: { text: String(query) },
          topK,
          filter: {
            noteId: { $eq: String(noteId) },
            version: { $eq: Number(version) },
          },
        },
        fields: ['chunk_text', 'noteId', 'version', 'locationLabel'],
      });

      const hits = response?.result?.hits || [];
      return hits.map((hit) => ({
        chunkId: hit._id,
        score: typeof hit._score === 'number' ? hit._score : 0,
        locationLabel: hit.fields?.locationLabel || null,
      }));
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      throw new AppError(
        503,
        'AI_PROVIDER_UNAVAILABLE',
        'Passage retrieval service is temporarily unavailable. Please try again.',
        { retryable: true }
      );
    }
  }

  async function deleteNoteVectors(noteId) {
    if (!apiKey || !indexName) {
      return;
    }
    const index = getIndex();
    const filter = {
      noteId: { $eq: String(noteId) },
    };

    if (index.documents && typeof index.documents.delete === 'function') {
      await index.documents.delete({ filter });
    } else {
      await index.deleteMany({ filter });
    }
  }

  return {
    indexNote,
    searchNotePassages,
    deleteNoteVectors,
  };
}

module.exports = {
  createPineconeAdapter,
};
