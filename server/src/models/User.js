import mongoose from 'mongoose';

/**
 * Mongoose User — kept as a lightweight compatibility shim so that existing
 * code referencing req.user._id / req.user.email continues to work.
 * Password hashing is now handled entirely by BetterAuth; this model no longer
 * needs (or stores) a real credential.
 */
const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Name is required'],
    trim: true,
    maxlength: 100,
  },
  email: {
    type: String,
    required: [true, 'Email is required'],
    unique: true,
    lowercase: true,
    trim: true,
    match: [/^\S+@\S+\.\S+$/, 'Please use a valid email address'],
  },
  // No longer required — BetterAuth stores & manages the credential.
  password: {
    type: String,
    select: false,
  },
}, { timestamps: true });

export default mongoose.model('User', userSchema);
