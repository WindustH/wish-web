// A four-minute mono recording fits the 8 MiB native media budget at 16 kHz.
// Decode locally: MediaRecorder produces different containers on Chromium and Safari.
export const maxVoiceSeconds = 240;
const rate = 16000;
export const canRecordVoice = () =>
  typeof MediaRecorder !== 'undefined' &&
  typeof OfflineAudioContext !== 'undefined' &&
  typeof navigator.mediaDevices?.getUserMedia === 'function';

export async function voiceWav(blob: Blob) {
  const decoded = await new OfflineAudioContext(1, 1, rate).decodeAudioData(await blob.arrayBuffer());
  if (decoded.duration < 0.15 || decoded.duration > maxVoiceSeconds + 5) throw new Error('Invalid voice duration');
  const frames = decoded.length;
  const buffer = new ArrayBuffer(44 + frames * 2);
  const view = new DataView(buffer);
  const tag = (at: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i));
  };
  tag(0, 'RIFF');
  view.setUint32(4, buffer.byteLength - 8, true);
  tag(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, frames * 2, true);
  const samples = decoded.getChannelData(0);
  for (let i = 0; i < frames; i++)
    view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
  return buffer;
}
