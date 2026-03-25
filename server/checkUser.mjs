import mongoose from 'mongoose';
import 'dotenv/config';

async function check() {
  try {
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/quicksubs');
    const User = mongoose.model('User', new mongoose.Schema({ email: String, name: String }));
    const users = await User.find({}).lean();
    console.log("USERS_LIST:", JSON.stringify(users, null, 2));
  } catch (err) {
    console.error("OH NO:", err);
  } finally {
    process.exit(0);
  }
}
check();
