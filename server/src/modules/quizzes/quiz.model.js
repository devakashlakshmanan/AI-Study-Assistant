const mongoose = require('mongoose');

const quizQuestionSchema = new mongoose.Schema(
  {
    questionId: {
      type: String,
      required: true,
    },
    concept: {
      type: String,
      trim: true,
      default: 'General',
    },
    prompt: {
      type: String,
      required: true,
      trim: true,
    },
    options: {
      type: [String],
      required: true,
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length === 4,
        message: 'Each question must have exactly 4 options.',
      },
    },
    correctIndex: {
      type: Number,
      required: true,
      min: 0,
      max: 3,
    },
    explanation: {
      type: String,
      default: '',
      trim: true,
    },
    sourceChunkId: {
      type: String,
      default: null,
    },
    sourceNoteVersion: {
      type: Number,
      default: null,
    },
  },
  { _id: false }
);

const quizSchema = new mongoose.Schema(
  {
    workspaceId: {
      type: String,
      default: 'shared-demo',
      index: true,
    },
    title: {
      type: String,
      required: [true, 'Quiz title is required.'],
      trim: true,
      maxlength: [200, 'Quiz title must be 200 characters or fewer.'],
    },
    noteId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Note',
      default: null,
      index: true,
    },
    noteVersion: {
      type: Number,
      default: null,
    },
    generationType: {
      type: String,
      enum: ['manual', 'ai'],
      required: true,
      default: 'manual',
    },
    questions: {
      type: [quizQuestionSchema],
      required: true,
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length >= 1,
        message: 'Quiz must contain at least one question.',
      },
    },
  },
  {
    timestamps: true,
  }
);

const Quiz = mongoose.models.Quiz || mongoose.model('Quiz', quizSchema);

module.exports = {
  Quiz,
};
