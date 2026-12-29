const WAV_HEADER_BYTES = 44;
const PCM16_BYTES_PER_SAMPLE = 2;

export function encodePcm16Wav(samples: Float32Array, sampleRate: number): Blob {
  if (!Number.isInteger(sampleRate) || sampleRate <= 0) {
    throw new RangeError("WAV sample rate must be a positive integer.");
  }
  const dataBytes = samples.length * PCM16_BYTES_PER_SAMPLE;
  const buffer = new ArrayBuffer(WAV_HEADER_BYTES + dataBytes);
  const view = new DataView(buffer);
  const text = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index++) view.setUint8(offset + index, value.charCodeAt(index));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * PCM16_BYTES_PER_SAMPLE, true);
  view.setUint16(32, PCM16_BYTES_PER_SAMPLE, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, dataBytes, true);
  for (let index = 0; index < samples.length; index++) {
    const sample = Math.max(-1, Math.min(1, samples[index]));
    view.setInt16(WAV_HEADER_BYTES + index * PCM16_BYTES_PER_SAMPLE, sample < 0 ? Math.round(sample * 32768) : Math.round(sample * 32767), true);
  }
  return new Blob([buffer], { type: "audio/wav" });
}

export function mixToMono(channels: readonly Float32Array[], start: number, length: number): Float32Array {
  const output = new Float32Array(length);
  if (channels.length === 0) return output;
  for (const channel of channels) {
    for (let index = 0; index < length; index++) output[index] += channel[start + index] ?? 0;
  }
  const scale = 1 / channels.length;
  for (let index = 0; index < length; index++) output[index] *= scale;
  return output;
}

export async function decodePcm16WavChunks(audio: Blob, sampleRate: number, maxBytes: number) {
  // Web Audio decodes and resamples one saved file or recording part at a time.
  const context = new OfflineAudioContext(1, 1, sampleRate);
  const decoded = await context.decodeAudioData(await audio.arrayBuffer());
  if (!decoded.length) throw new Error("The audio file has no samples.");
  return encodePcm16WavChunks(decoded, maxBytes);
}

function* encodePcm16WavChunks(audio: AudioBuffer, maxBytes: number) {
  const framesPerChunk = Math.floor((maxBytes - WAV_HEADER_BYTES) / PCM16_BYTES_PER_SAMPLE);
  if (framesPerChunk < 1) throw new RangeError("The WAV byte limit must fit at least one sample.");
  const channels = Array.from({ length: audio.numberOfChannels }, (_, index) => audio.getChannelData(index));
  for (let start = 0; start < audio.length; start += framesPerChunk) {
    const frames = Math.min(framesPerChunk, audio.length - start);
    const samples = mixToMono(channels, start, frames);
    yield {
      audio: encodePcm16Wav(samples, audio.sampleRate),
      startSeconds: start / audio.sampleRate,
      durationSeconds: frames / audio.sampleRate,
    };
  }
}
