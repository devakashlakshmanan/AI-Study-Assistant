const { buildNoteChunks, splitTextIntoChunks } = require('../../src/modules/notes/textExtractor');
const { extractJsonObject } = require('../../src/integrations/groq.adapter');
const {
  validateAndNormalizeQuestion,
  sanitizeQuizForTaking,
} = require('../../src/modules/quizzes/quizzes.service');

describe('Unit Tests: Chunking, JSON Parsing, and Quiz Validation', () => {
  test('buildNoteChunks creates stable versioned IDs and preserves PDF page labels', () => {
    const chunks = buildNoteChunks({
      noteId: 'note123',
      version: 2,
      sourceType: 'pdf',
      content: 'Page 1 text\n\nPage 2 text',
      pages: [
        { num: 1, text: 'Page 1 text' },
        { num: 2, text: 'Page 2 text' },
      ],
    });

    expect(chunks).toHaveLength(2);
    expect(chunks[0].chunkId).toBe('note123_v2_p1_c0');
    expect(chunks[0].pageNumber).toBe(1);
    expect(chunks[0].locationLabel).toBe('Page 1');
    expect(chunks[1].chunkId).toBe('note123_v2_p2_c1');
    expect(chunks[1].pageNumber).toBe(2);
    expect(chunks[1].locationLabel).toBe('Page 2');
  });

  test('splitTextIntoChunks splits long text with overlap', () => {
    const longText = 'word '.repeat(250).trim();
    const parts = splitTextIntoChunks(longText, 300, 50);
    expect(parts.length).toBeGreaterThan(2);
    for (const part of parts) {
      expect(part.length).toBeLessThanOrEqual(300);
    }
  });

  test('extractJsonObject parses plain JSON and fenced markdown JSON blocks', () => {
    expect(extractJsonObject('{"status":"ok"}')).toEqual({ status: 'ok' });
    expect(extractJsonObject('```json\n{"status":"answered"}\n```')).toEqual({
      status: 'answered',
    });
    expect(() => extractJsonObject('not valid json')).toThrow();
  });

  test('validateAndNormalizeQuestion rejects duplicate options and invalid sourceChunkId', () => {
    expect(() =>
      validateAndNormalizeQuestion({
        prompt: 'Q1?',
        options: ['A', 'a', 'C', 'D'],
        correctIndex: 0,
      })
    ).toThrow('distinct');

    expect(() =>
      validateAndNormalizeQuestion(
        {
          prompt: 'Q1?',
          options: ['A', 'B', 'C', 'D'],
          correctIndex: 1,
          sourceChunkId: 'missing_chunk',
        },
        {
          requireSourceChunk: true,
          validChunkIds: new Set(['real_chunk']),
          noteVersion: 1,
        }
      )
    ).toThrow('sourceChunkId');
  });

  test('sanitizeQuizForTaking strips correctIndex and explanation from quiz payload', () => {
    const sanitized = sanitizeQuizForTaking({
      _id: 'q1',
      workspaceId: 'shared-demo',
      title: 'Sample Quiz',
      noteId: 'n1',
      noteVersion: 1,
      generationType: 'ai',
      questions: [
        {
          questionId: 'id-1',
          concept: 'Osmosis',
          prompt: 'What is osmosis?',
          options: ['A', 'B', 'C', 'D'],
          correctIndex: 2,
          explanation: 'Secret answer key explanation',
          sourceChunkId: 'c1',
          sourceNoteVersion: 1,
        },
      ],
    });

    expect(sanitized.questions[0].correctIndex).toBeUndefined();
    expect(sanitized.questions[0].explanation).toBeUndefined();
    expect(sanitized.questions[0].prompt).toBe('What is osmosis?');
  });
});
