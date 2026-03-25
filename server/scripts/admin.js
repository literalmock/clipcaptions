#!/usr/bin/env node
import 'dotenv/config';
import mongoose from 'mongoose';
import InviteCode from '../src/models/InviteCode.js';
import BetaUser from '../src/models/BetaUser.js';
import Waitlist from '../src/models/Waitlist.js';
import Feedback from '../src/models/Feedback.js';

const MONGODB_URI = process.env.MONGODB_URI;

if (!MONGODB_URI) {
  console.error('❌ MONGODB_URI not found in env.');
  process.exit(1);
}

const command = process.argv[2];
const args = process.argv.slice(3);

const showHelp = () => {
  console.log('\n🔧 Clip Captions Admin CLI');
  console.log(`-------------------
Commands:
  stats                 - Show system statistics
  codes                 - List all invite codes
  generate <count>      - Generate N invite codes
  waitlist              - List waitlist
  users                 - List beta users
  invite <email>        - Invite a specific email from waitlist
  feedback              - List feedback
  `);
  process.exit(0);
};

if (!command || command === 'help') {
  showHelp();
}

const run = async () => {
  try {
    await mongoose.connect(MONGODB_URI);

    if (command === 'stats') {
      const waitlist = await Waitlist.countDocuments({ status: 'waiting' });
      const users = await BetaUser.countDocuments();
      const codes = await InviteCode.countDocuments({ isActive: true });
      const feedback = await Feedback.countDocuments();
      console.log('📊 Clip Captions Stats');
      console.log('Waitlist (waiting):', waitlist);
      console.log('Beta Users:', users);
      console.log('Active Codes:', codes);
      console.log('Feedback items:', feedback);
    } 
    else if (command === 'codes') {
      const codes = await InviteCode.find().sort({ createdAt: -1 }).limit(50);
      console.table(codes.map(c => ({
        Code: c.code,
        Tier: c.tier,
        Uses: `${c.currentUses}/${c.maxUses}`,
        Active: c.isActive
      })));
    }
    else if (command === 'generate') {
      const count = parseInt(args[0]) || 1;
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      const codes = [];
      for (let i = 0; i < count; i++) {
        let code = 'QS-';
        for (let j = 0; j < 6; j++) code += chars.charAt(Math.floor(Math.random() * chars.length));
        codes.push({ code, tier: 'beta' });
      }
      const created = await InviteCode.insertMany(codes);
      console.table(created.map(c => ({ Code: c.code, Tier: c.tier })));
    }
    else if (command === 'waitlist') {
      const list = await Waitlist.find().sort({ createdAt: 1 }).limit(50);
      console.table(list.map(w => ({
        Email: w.email,
        Status: w.status,
        Source: w.source,
        Date: w.createdAt.toISOString().split('T')[0]
      })));
    }
    else if (command === 'users') {
      const users = await BetaUser.find().sort({ lastActiveAt: -1 }).limit(50);
      console.table(users.map(u => ({
        Email: u.email,
        Tier: u.tier,
        Videos: u.usage.totalVideos,
        LastActive: u.lastActiveAt.toISOString().split('T')[0]
      })));
    }
    else if (command === 'invite') {
      const email = args[0];
      if (!email) {
        console.log('Please provide an email: admin.js invite user@example.com');
        return;
      }
      
      const w = await Waitlist.findOne({ email: email.toLowerCase() });
      if (!w) {
        console.log('User not found on waitlist.');
        return;
      }
      
      // Gen code
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let code = 'QS-';
      for (let j = 0; j < 6; j++) code += chars.charAt(Math.floor(Math.random() * chars.length));
      
      await InviteCode.create({ code, tier: 'beta', maxUses: 1, notes: `For waitlist: ${email}` });
      w.status = 'invited';
      w.inviteCodeSent = code;
      w.invitedAt = new Date();
      await w.save();
      
      console.log(`✅ Invited ${email}. Code: ${code}`);
    }
    else if (command === 'feedback') {
      const items = await Feedback.find().sort({ createdAt: -1 }).limit(20);
      items.forEach(f => {
        console.log(`\n[${f.type.toUpperCase()}] from ${f.email || 'Anon'} (${f.status})`);
        console.log(`Message: ${f.message}`);
        if(f.url) console.log(`URL: ${f.url}`);
      });
      console.log('\n');
    }
    else {
      console.log('Unknown command:', command);
      showHelp();
    }

  } catch (err) {
    console.error('❌ Error:', err.message);
  } finally {
    await mongoose.disconnect();
    process.exit(0);
  }
};

run();
