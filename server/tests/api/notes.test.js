const request = require('supertest');
const { createApp } = require('../../src/app');
const { createNotesService } = require('../../src/modules/notes/notes.service');
const { createNotesRouter } = require('../../src/modules/notes/notes.routes');
const { createInMemoryCollection } = require('../fixtures/inMemoryModels');
const { buildTestPdf } = require('../fixtures/pdfFixture');

function setupNotesTestApp(indexerOverride = null) {
  const NoteModel = createInMemoryCollection();
  const NoteChunkModel = createInMemoryCollection();
  const indexer = indexerOverride || {
    indexNote: jest.fn().mockResolvedValue(undefined),
    deleteNoteVectors: jest.fn().mockResolvedValue(undefined),
  };

  const notesService = createNotesService({ NoteModel, NoteChunkModel, indexer });
  const app = createApp({
    routes: {
      '/api/notes': createNotesRouter(notesService),
    },
  });

  return { app, NoteModel, NoteChunkModel, indexer };
}

describe('Notes CRUD and Uploads API', () => {
  test('creates, lists, filters, reads, updates metadata without re-indexing, and deletes a typed note', async () => {
    const { app, indexer } = setupNotesTestApp();

    const createRes = await request(app)
      .post('/api/notes')
      .send({
        title: 'Cellular Respiration',
        subject: 'Biology',
        content: 'Glycolysis breaks down glucose into pyruvate.\n\nThe Krebs cycle produces NADH and FADH2.',
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.note.title).toBe('Cellular Respiration');
    expect(createRes.body.note.indexingStatus).toBe('ready');
    expect(createRes.body.note.currentVersion).toBe(1);
    expect(createRes.body.chunks.length).toBe(2);
    expect(createRes.body.chunks[0].locationLabel).toBe('Section 1');
    expect(createRes.body.chunks[1].locationLabel).toBe('Section 2');
    expect(indexer.indexNote).toHaveBeenCalledTimes(1);

    const noteId = createRes.body.note._id;

    // List with subject filter and title search
    const listRes = await request(app).get('/api/notes?subject=biology&search=Respiration');
    expect(listRes.status).toBe(200);
    expect(listRes.body.notes).toHaveLength(1);

    // Metadata-only edit should NOT re-index or bump version
    const metaPatchRes = await request(app)
      .patch(`/api/notes/${noteId}`)
      .send({ title: 'Cellular Respiration v2' });

    expect(metaPatchRes.status).toBe(200);
    expect(metaPatchRes.body.reindexed).toBe(false);
    expect(metaPatchRes.body.note.currentVersion).toBe(1);
    expect(indexer.indexNote).toHaveBeenCalledTimes(1);

    // Content edit SHOULD bump version and re-index
    const contentPatchRes = await request(app)
      .patch(`/api/notes/${noteId}`)
      .send({ content: 'Updated content about ATP synthase.' });

    expect(contentPatchRes.status).toBe(200);
    expect(contentPatchRes.body.reindexed).toBe(true);
    expect(contentPatchRes.body.note.currentVersion).toBe(2);
    expect(indexer.indexNote).toHaveBeenCalledTimes(2);
    expect(indexer.deleteNoteVectors).toHaveBeenCalledWith(noteId);

    // Delete note
    const deleteRes = await request(app).delete(`/api/notes/${noteId}`);
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body.deleted).toBe(true);

    const getAfterDelete = await request(app).get(`/api/notes/${noteId}`);
    expect(getAfterDelete.status).toBe(404);
  });

  test('uploads a 2-page text-based PDF and preserves page numbers in chunks', async () => {
    const { app } = setupNotesTestApp();
    const pdfBuffer = buildTestPdf([
      'Mitochondria generate most of the cell supply of ATP.',
      'Chloroplasts conduct photosynthesis in plant cells.',
    ]);

    const res = await request(app)
      .post('/api/notes')
      .field('title', 'Organelles')
      .field('subject', 'Biology')
      .attach('file', pdfBuffer, { filename: 'organelles.pdf', contentType: 'application/pdf' });

    expect(res.status).toBe(201);
    expect(res.body.note.sourceType).toBe('pdf');
    expect(res.body.chunks).toHaveLength(2);
    expect(res.body.chunks[0].pageNumber).toBe(1);
    expect(res.body.chunks[0].locationLabel).toBe('Page 1');
    expect(res.body.chunks[1].pageNumber).toBe(2);
    expect(res.body.chunks[1].locationLabel).toBe('Page 2');
  });

  test('rejects image-only PDFs, unsupported file types, empty input, and invalid IDs', async () => {
    const { app } = setupNotesTestApp();

    // Image-only / blank PDF
    const blankPdf = buildTestPdf([null]);
    const blankRes = await request(app)
      .post('/api/notes')
      .field('title', 'Scanned')
      .field('subject', 'History')
      .attach('file', blankPdf, { filename: 'scan.pdf', contentType: 'application/pdf' });

    expect(blankRes.status).toBe(400);
    expect(blankRes.body.error.code).toBe('IMAGE_ONLY_PDF');

    // Unsupported file type
    const pngRes = await request(app)
      .post('/api/notes')
      .field('title', 'Diagram')
      .field('subject', 'Physics')
      .attach('file', Buffer.from('fake-png-bytes'), { filename: 'diagram.png', contentType: 'image/png' });

    expect(pngRes.status).toBe(400);
    expect(pngRes.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');

    // Empty content
    const emptyRes = await request(app)
      .post('/api/notes')
      .send({ title: 'Empty', subject: 'Math', content: '   ' });

    expect(emptyRes.status).toBe(400);
    expect(emptyRes.body.error.code).toBe('EMPTY_NOTE_CONTENT');

    // Invalid ID
    const invalidIdRes = await request(app).get('/api/notes/not-an-object-id');
    expect(invalidIdRes.status).toBe(400);
    expect(invalidIdRes.body.error.code).toBe('INVALID_ID');
  });
});
