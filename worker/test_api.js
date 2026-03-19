import fs from 'fs';
import 'dotenv/config';

async function test() {
  const filePath = fs.readdirSync('tmp').find(f => f.endsWith('.wav'));
  if (!filePath) {
    console.log('No wav file found in tmp');
    // Create a dummy wav file just for testing the API structure
    fs.writeFileSync('test.wav', Buffer.from([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45, 
      0x66, 0x6d, 0x74, 0x20, 0x10, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 
      0x44, 0xac, 0x00, 0x00, 0x88, 0x58, 0x01, 0x00, 0x02, 0x00, 0x10, 0x00, 
      0x64, 0x61, 0x74, 0x61, 0x00, 0x00, 0x00, 0x00
    ]));
  }
  
  const targetFile = filePath ? `tmp/${filePath}` : 'test.wav';
  console.log('Using file:', targetFile);

  const formData = new FormData();
  formData.append('file', new Blob([fs.readFileSync(targetFile)]), 'test.wav');
  formData.append('model', 'saaras:v3');
  formData.append('mode', 'translit');
  formData.append('with_timestamps', 'true');
  
  try {
    const res = await fetch('https://api.sarvam.ai/speech-to-text', {
      method: 'POST',
      headers: {
        'api-subscription-key': process.env.SARVAM_API_KEY
      },
      body: formData
    });
    
    console.log(res.status);
    const data = await res.json();
    console.log(JSON.stringify(data, null, 2));
  } catch (e) {
    console.error(e);
  }
}

test();
