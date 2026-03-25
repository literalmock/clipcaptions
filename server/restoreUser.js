import mongoose from 'mongoose';
import User from './src/models/User.js';
import 'dotenv/config';

async function restore() {
  try {
    const uri = process.env.MONGODB_URI || 'mongodb+srv://admin:ri4p6bzRA2Mndjkm@cluster0.jlomruu.mongodb.net/quickcaps';
    await mongoose.connect(uri);

    const oldId = new mongoose.Types.ObjectId('69b2da128e57a8e340ca825e');
    console.log("Recreating user with ID:", oldId);

    const u = new User({
      _id: oldId,
      name: 'Shivam',
      email: 'sg946511@gmail.com',
      password: 'Jlkufkgb'
    });

    await u.save();
    console.log("USER RESTORED SUCCESSFULLY!");
  } catch (err) {
    console.error("OH NO:", err);
  } finally {
    process.exit(0);
  }
}
restore();
