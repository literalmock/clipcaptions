import mongoose from 'mongoose';

const feedbackSchema = new mongoose.Schema(
  {
    email: {
      type: String,
    },
    type: {
      type: String,
      enum: ['feedback', 'bug', 'feature'],
      required: true,
    },
    message: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ['new', 'read', 'in-progress', 'resolved', 'wont-fix'],
      default: 'new',
    },
    url: {
      type: String,
    },
    userAgent: {
      type: String,
    },
    adminNotes: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

const Feedback = mongoose.model('Feedback', feedbackSchema);

export default Feedback;
