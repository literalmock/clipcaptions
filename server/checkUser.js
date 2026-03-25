import mongoose from 'mongoose';
import 'dotenv/config';

async function check() {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/quicksubs');
  const User = mongoose.model('User', new mongoose.Schema({ email: String, name: String }));
  const users = await User.find({}).lean();
  console.log("USERS:", users);
  process.exit(0);
}
check();
