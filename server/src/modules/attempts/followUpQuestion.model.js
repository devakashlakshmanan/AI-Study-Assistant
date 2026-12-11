const mongoose = require('mongoose');

const followUpQuestionSchema = new mongoose.Schema(
  {
    followUpId: {
      type: String,
      required: true,
      unique: true,
    },
    parentAttemptId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Attempt',
      required: true,
      index: true,
    },
    parentQuestionId: {
      type: String,
      required: true,
    },
    noteId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Note',
      default: null,
    },
    concept: {
      type: String,
      required: true,
    },
    prompt: {
      type: String,
      required: true,
    },
    options: {
      type: [String],
      required: true,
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
    },
    sourceChunkId: {
      type: String,
      required: true,
    },
    sourceNoteVersion: {
      type: Number,
      required: true,
    },
    locationLabel: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

const FollowUpQuestion =
  mongoose.models.FollowUpQuestion || mongoose.model('FollowUpQuestion', followUpQuestionSchema);

module.exports = {
  FollowUpQuestion,
};
