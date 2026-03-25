import mongoose from 'mongoose';

async function check() {
  try {
    const uri = 'mongodb+srv://admin:ri4p6bzRA2Mndjkm@cluster0.jlomruu.mongodb.net/quickcaps?retryWrites=true&w=majority&appName=Cluster0';
    await mongoose.connect(uri);
    const Video = mongoose.model('Video', new mongoose.Schema({ title: String, userId: mongoose.Schema.Types.ObjectId }));
    const vid = await Video.findOne({ title: '5.mp4' }).lean();
    console.log("FOUND_ORPHAN_USER_ID:", vid?.userId);
  } catch (err) {
    console.error("OH NO:", err);
  } finally {
    process.exit(0);
  }
}
check();
