const path = require('path');
const { PDFParse } = require('pdf-parse');
const { AppError } = require('../../middleware/errorHandler');

const MAX_CHUNK_CHARS = 800;
const CHUNK_OVERLAP_CHARS = 100;

function normalizeWhitespace(text) {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/\u0000/g, '')
    .trim();
}

function splitTextIntoChunks(text, maxChars = MAX_CHUNK_CHARS, overlap = CHUNK_OVERLAP_CHARS) {
  const cleaned = normalizeWhitespace(text);
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];

  const chunks = [];
  let start = 0;
  while (start < cleaned.length) {
    let end = Math.min(start + maxChars, cleaned.length);
    if (end < cleaned.length) {
      const lastBreak = Math.max(
        cleaned.lastIndexOf('\n', end),
        cleaned.lastIndexOf('. ', end),
        cleaned.lastIndexOf(' ', end)
      );
      if (lastBreak > start + Math.floor(maxChars * 0.5)) {
        end = lastBreak + 1;
      }
    }
    const slice = cleaned.slice(start, end).trim();
    if (slice) {
      chunks.push(slice);
    }
    if (end >= cleaned.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return chunks;
}

function detectFileType(file) {
  const ext = path.extname(file.originalname || '').toLowerCase();
  const mime = (file.mimetype || '').toLowerCase();

  if (ext === '.pdf' || mime === 'application/pdf') {
    return 'pdf';
  }
  if (ext === '.txt' || mime === 'text/plain') {
    return 'txt';
  }
  throw new AppError(
    400,
    'UNSUPPORTED_FILE_TYPE',
    'Unsupported file type. Please upload a text-based PDF (.pdf) or plain text (.txt) file.'
  );
}

async function extractNoteContent({ file, content }) {
  if (!file) {
    const normalized = normalizeWhitespace(content);
    if (!normalized) {
      throw new AppError(400, 'EMPTY_NOTE_CONTENT', 'Note content cannot be empty.');
    }
    return {
      sourceType: 'typed',
      originalFilename: null,
      content: normalized,
      pages: null,
    };
  }

  if (!file.buffer || file.buffer.length === 0) {
    throw new AppError(400, 'EMPTY_FILE', 'Uploaded file is empty.');
  }

  const fileType = detectFileType(file);

  if (fileType === 'txt') {
    const decoded = normalizeWhitespace(file.buffer.toString('utf8'));
    if (!decoded) {
      throw new AppError(400, 'EMPTY_NOTE_CONTENT', 'Uploaded TXT file contains no text.');
    }
    return {
      sourceType: 'txt',
      originalFilename: file.originalname || 'note.txt',
      content: decoded,
      pages: null,
    };
  }

  let parser;
  try {
    const pdfBytes = Uint8Array.from(file.buffer);
    parser = new PDFParse({ data: pdfBytes });
    const parsed = await parser.getText();
    const hasPagesArray = Array.isArray(parsed.pages);
    const pages = hasPagesArray
      ? parsed.pages
          .map((p) => ({
            num: Number(p.num) || 1,
            text: normalizeWhitespace(p.text),
          }))
          .filter((p) => p.text.length > 0)
      : [];

    const combinedText = hasPagesArray
      ? pages.map((p) => p.text).join('\n\n')
      : normalizeWhitespace(parsed.text);

    if (!combinedText) {
      throw new AppError(
        400,
        'IMAGE_ONLY_PDF',
        'This PDF has no extractable text (it may be scanned or image-only). Please upload a text-based PDF or TXT file.'
      );
    }

    return {
      sourceType: 'pdf',
      originalFilename: file.originalname || 'note.pdf',
      content: combinedText,
      pages: pages.length > 0 ? pages : [{ num: 1, text: combinedText }],
    };
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    throw new AppError(
      400,
      'PDF_PARSE_ERROR',
      'Could not read the uploaded PDF. Ensure it is a valid, unencrypted text-based PDF.'
    );
  } finally {
    if (parser && typeof parser.destroy === 'function') {
      await parser.destroy().catch(() => {});
    }
  }
}

function buildNoteChunks({ noteId, version, sourceType, content, pages }) {
  const chunks = [];
  let chunkIndex = 0;

  if (sourceType === 'pdf' && Array.isArray(pages) && pages.length > 0) {
    for (const page of pages) {
      const pageChunks = splitTextIntoChunks(page.text);
      for (const piece of pageChunks) {
        chunks.push({
          chunkId: `${noteId}_v${version}_p${page.num}_c${chunkIndex}`,
          noteId,
          version,
          chunkIndex,
          pageNumber: page.num,
          sectionNumber: null,
          locationLabel: `Page ${page.num}`,
          text: piece,
        });
        chunkIndex += 1;
      }
    }
    return chunks;
  }

  // For typed or TXT notes, split by blank lines into sections, then chunk long sections.
  const rawSections = normalizeWhitespace(content)
    .split(/\n{2,}/)
    .map((s) => s.trim())
    .filter(Boolean);

  const sections = rawSections.length > 0 ? rawSections : [normalizeWhitespace(content)];

  sections.forEach((sectionText, idx) => {
    const sectionNumber = idx + 1;
    const sectionChunks = splitTextIntoChunks(sectionText);
    for (const piece of sectionChunks) {
      chunks.push({
        chunkId: `${noteId}_v${version}_s${sectionNumber}_c${chunkIndex}`,
        noteId,
        version,
        chunkIndex,
        pageNumber: null,
        sectionNumber,
        locationLabel: `Section ${sectionNumber}`,
        text: piece,
      });
      chunkIndex += 1;
    }
  });

  return chunks;
}

module.exports = {
  extractNoteContent,
  buildNoteChunks,
  splitTextIntoChunks,
};
