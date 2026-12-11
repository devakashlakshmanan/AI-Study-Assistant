const mongoose = require('mongoose');

const reviewItemSchema = new mongoose.Schema(
  {
    questionId: { type: String, required: true },
    concept: { type: String, default: 'General' },
    prompt: { type: String, required: true },
    options: { type: [String], required: true },
    selectedIndex: { type: Number, required: true },
    correctIndex: { type: Number, required: true },
    isCorrect: { type: Boolean, required: true },
    explanation: { type: String, default: '' },
    sourceChunkId: { type: String, default: null },
    sourceNoteVersion: { type: Number, default: null },
    locationLabel: { type: String, default: null },
  },
  { _id: false }
);

const attemptSchema = new mongoose.Schema(
  {
    workspaceId: {
      type: String,
      default: 'shared-demo',
      index: true,
    },
    quizId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Quiz',
      default: null,
      index: true,
    },
    quizTitle: {
      type: String,
      required: true,
      trim: true,
    },
    noteId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Note',
      default: null,
    },
    attemptType: {
      type: String,
      enum: ['original', 'follow_up'],
      default: 'original',
      index: true,
    },
    parentAttemptId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Attempt',
      default: null,
      index: true,
    },
    parentQuestionId: {
      type: String,
      default: null,
    },
    score: {
      type: Number,
      required: true,
      min: 0,
    },
    total: {
      type: Number,
      required: true,
      min: 1,
    },
    selections: {
      type: [
        {
          questionId: { type: String, required: true },
          selectedIndex: { type: Number, required: true },
          _id: false,
        },
      ],
      default: [],
    },
    review: {
      type: [reviewItemSchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

attemptSchema.index({ createdAt: -1 });

const Attempt = mongoose.models.Attempt || mongoose.model('Attempt', attemptSchema);

module.exports = {
  Attempt,
};
