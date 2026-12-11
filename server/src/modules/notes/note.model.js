const mongoose = require('mongoose');

const noteSchema = new mongoose.Schema(
  {
    workspaceId: {
      type: String,
      default: 'shared-demo',
      index: true,
    },
    title: {
      type: String,
      required: [true, 'Note title is required.'],
      trim: true,
      maxlength: [200, 'Note title must be 200 characters or fewer.'],
    },
    subject: {
      type: String,
      required: [true, 'Note subject is required.'],
      trim: true,
      maxlength: [100, 'Note subject must be 100 characters or fewer.'],
    },
    sourceType: {
      type: String,
      enum: ['typed', 'txt', 'pdf'],
      required: true,
      default: 'typed',
    },
    originalFilename: {
      type: String,
      default: null,
    },
    content: {
      type: String,
      required: [true, 'Note content is required.'],
    },
    currentVersion: {
      type: Number,
      default: 1,
      min: 1,
    },
    indexingStatus: {
      type: String,
      enum: ['pending', 'processing', 'ready', 'failed'],
      default: 'pending',
    },
    indexingError: {
      type: String,
      default: null,
    },
    chunkCount: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
  }
);

noteSchema.index({ subject: 1, updatedAt: -1 });
noteSchema.index({ title: 1 });

const Note = mongoose.models.Note || mongoose.model('Note', noteSchema);

module.exports = {
  Note,
};
