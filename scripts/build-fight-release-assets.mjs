import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

const art = 'public/fight-art';
const previews = join(art, 'previews');
const audio = 'public/fight-audio';
await Promise.all([mkdir(previews, { recursive: true }), mkdir(audio, { recursive: true })]);

// Two idle cells per fighter. The combat atlases stay at full resolution.
for (const file of await readdir(art)) {
  const id = file.match(/^(.+)-sheet-.+\.webp$/)?.[1];
  if (!id) continue;
  const path = join(art, file);
  const { width, height } = await sharp(path).metadata();
  const cellWidth = Math.floor(width / 4);
  const cellHeight = Math.floor(height / 4);
  await sharp(path)
    .extract({ left: 0, top: 0, width: cellWidth * 2, height: cellHeight })
    .resize(432, 216, { fit: 'fill', kernel: 'nearest' })
    .webp({ quality: 80, alphaQuality: 88 })
    .toFile(join(previews, id + '.webp'));
}

// Tide at Dusk. Original 16-bar loop in A minor at 124 bpm.
const rate = 22050;
const beat = 60 / 124;
const mix = new Float32Array(Math.round(64 * beat * rate));
const tau = Math.PI * 2;
const hz = note => 440 * 2 ** ((note - 69) / 12);
let seed = 15158;
const noise = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2147483648 - 1;
};
function voice(startBeat, seconds, synth) {
  const start = Math.round(startBeat * beat * rate);
  const length = Math.round(seconds * rate);
  for (let i = 0; i < length; i++) {
    const time = i / rate;
    const envelope = Math.min(1, i / 100, (length - i) / 250);
    mix[(i + start) % mix.length] += envelope * synth(time);
  }
}
const pulse = phase => Math.sin(phase) + .21 * Math.sin(3 * phase) + .08 * Math.sin(5 * phase);
const melody = [
  [76, 79, 81, 79, 76, 74, 72, null],
  [76, null, 77, 76, 72, 74, 76, null],
  [74, 77, 79, 77, 74, 72, 69, null],
  [71, null, 74, 76, 79, 77, 74, null],
  [76, 79, 81, null, 84, 81, 79, null],
  [77, 76, 72, 76, 81, 79, 77, null],
  [74, null, 77, 81, 86, 84, 81, 77],
  [79, 77, 74, 71, 74, 77, 76, null],
];
const bass = [45, 41, 38, 43, 45, 41, 38, 40];
const chords = [[57, 60, 64], [53, 57, 60], [50, 53, 57], [55, 59, 62],
  [57, 60, 64], [53, 57, 60], [50, 53, 57], [52, 56, 59]];

for (let bar = 0; bar < 16; bar++) {
  const section = bar % 8;
  for (const [step, note] of melody[section].entries()) {
    if (note === null) continue;
    const at = bar * 4 + step / 2;
    const pitch = hz(note + (bar >= 12 && step === 6 ? 12 : 0));
    voice(at, .205, t => .091 * pulse(tau * pitch * t) * Math.exp(-7 * t));
    voice(at + .75, .19, t => .023 * Math.sin(tau * pitch * t) * Math.exp(-10 * t));
  }
  for (const [step, interval] of [[0, 0], [1.5, 12], [2, 0], [3.5, 7]]) {
    const pitch = hz(bass[section] + interval);
    voice(bar * 4 + step, .22, t => .14 * pulse(tau * pitch * t) * Math.exp(-10 * t));
  }
  for (const step of [.5, 2.5]) {
    for (const note of chords[section]) {
      voice(bar * 4 + step, .21, t => .034 * pulse(tau * hz(note + 12) * t) * Math.exp(-18 * t));
    }
  }
  for (const step of [0, 2.5]) {
    voice(bar * 4 + step, .15, t =>
      .18 * Math.sin(tau * (48 * t + 48 * (1 - Math.exp(-58 * t)) / 58)) * Math.exp(-22 * t));
  }
  for (const step of [1, 3]) {
    voice(bar * 4 + step, .10, t => (.08 * noise() + .048 * Math.sin(tau * 184 * t)) * Math.exp(-33 * t));
  }
  for (const step of [.5, 1.5, 2, 3.5]) {
    voice(bar * 4 + step, .077, t => .058 * noise() * Math.exp(-48 * t));
  }
  if (bar % 4 === 3) {
    voice(bar * 4 + 3.5, .42, t => .025 * noise() * Math.sin(Math.PI * t / .42) ** 2);
  }
}

const wav = Buffer.alloc(44 + mix.length * 2);
wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4);
wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(2 * rate, 28);
wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
wav.write('data', 36); wav.writeUInt32LE(2 * mix.length, 40);
for (const [index, value] of mix.entries()) wav.writeInt16LE(Math.round(Math.tanh(value * 1.45) * 32767), 44 + index * 2);
await writeFile(join(audio, 'tide-at-dusk.wav'), wav);
