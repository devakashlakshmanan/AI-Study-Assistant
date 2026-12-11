const mongoose = require('mongoose');

const noteChunkSchema = new mongoose.Schema(
  {
    chunkId: {
      type: String,
      required: true,
      unique: true,
    },
    noteId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Note',
      required: true,
      index: true,
    },
    version: {
      type: Number,
      required: true,
      min: 1,
    },
    chunkIndex: {
      type: Number,
      required: true,
      min: 0,
    },
    pageNumber: {
      type: Number,
      default: null,
    },
    sectionNumber: {
      type: Number,
      default: null,
    },
    locationLabel: {
      type: String,
      required: true,
    },
    text: {
      type: String,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

noteChunkSchema.index({ noteId: 1, version: 1, chunkIndex: 1 });

const NoteChunk = mongoose.models.NoteChunk || mongoose.model('NoteChunk', noteChunkSchema);

module.exports = {
  NoteChunk,
};
