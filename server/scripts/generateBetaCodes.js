import 'dotenv/config';
import mongoose from 'mongoose';
import fs from 'fs';
import InviteCode from '../src/models/InviteCode.js';

const MONGODB_URI = process.env.MONGODB_URI;

if (!MONGODB_URI) {
  console.error('❌ MONGODB_URI not found in environment variables.');
  process.exit(1);
}

const generateCodes = async () => {
  try {
    console.log('Connecting to MongoDB...');
    await mongoose.connect(MONGODB_URI);
    console.log('✅ Connected to MongoDB\n');

    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Avoid confusing chars (0, O, 1, I)
    const codesToCreate = [];
    
    // 30 days expiration
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 30);

    // First 5 founder, next 3 beta, last 2 beta
    const tiers = [
      'founder', 'founder', 'founder', 'founder', 'founder',
      'beta', 'beta', 'beta',
      'beta', 'beta'
    ];

    for (let i = 0; i < 10; i++) {
      let code = 'QS-';
      for (let j = 0; j < 6; j++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      codesToCreate.push({
        code,
        tier: tiers[i],
        maxUses: 1, 
        expiresAt,
        notes: `Initial batch generation, tier: ${tiers[i]}`
      });
    }

    const created = await InviteCode.insertMany(codesToCreate);
    
    console.log('✨ Generated 10 Beta Invite Codes ✨\n');
    console.table(created.map(c => ({
      Code: c.code,
      Tier: c.tier,
      Expires: c.expiresAt.toISOString().split('T')[0]
    })));

    // Save to tracking text file
    let fileContent = `Clip Captions Beta Tracking\nGenerated on: ${new Date().toISOString()}\n\n`;
    created.forEach(c => {
      fileContent += `[ ] ${c.code.padEnd(10)} (${c.tier.padEnd(8)}) - Given to: \n`;
    });
    
    fs.writeFileSync('beta-codes.txt', fileContent);
    console.log('\n📝 Saved tracking list to beta-codes.txt');

  } catch (err) {
    console.error('❌ Error building codes:', err.message);
  } finally {
    await mongoose.disconnect();
    console.log('Disconnected from MongoDB');
    process.exit(0);
  }
};

generateCodes();
