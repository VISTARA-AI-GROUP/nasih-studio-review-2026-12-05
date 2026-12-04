import { writeFile } from 'node:fs/promises';
import { textToEgyptianMp3 } from '../server/azureSpeech.ts';

const [text, output = 'nasih.mp3'] = process.argv.slice(2);
if (!text) {
  console.error('Usage: node scripts/synthesize-azure-speech.mjs "النص العربي" /path/to/nasih.mp3');
  process.exitCode = 1;
} else {
  try {
    const audio = await textToEgyptianMp3(text);
    await writeFile(output, audio, { mode: 0o600 });
    console.log(`MP3 saved (${audio.length} bytes).`);
  } catch (error) {
    console.error(error?.code || 'AZURE_SPEECH_FAILED');
    process.exitCode = 1;
  }
}
