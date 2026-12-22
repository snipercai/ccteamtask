/** DSH 语音转写的浏览器录音与 WAV 编码。 */

export interface VoiceReadiness {
  catalog: any | null;
  connected: boolean;
  error: string | null;
}

export type RecordingFailure =
  | 'unavailable'
  | 'permission'
  | 'empty'
  | 'cancelled'
  | 'interrupted'
  | 'deviceMissing';

export class RecordingError extends Error {
  constructor(readonly kind: RecordingFailure) {
    super(kind);
    this.name = 'RecordingError';
  }
}

/** 当前选中的 Provider 是否可以直接录音转写。 */
export function voiceReady(catalog: any): boolean {
  const providerId = catalog?.selection?.providerId;
  if (!providerId || !Array.isArray(catalog?.providers)) return false;
  const provider = catalog.providers.find((item: any) => item?.id === providerId);
  if (!provider) return false;
  const phase = provider.preparation?.phase;
  return phase === undefined || phase === 'ready' || phase === 'standby' || phase === 'waking';
}

export function voiceSelection(catalog: any): { providerId?: string; language?: string } {
  return {
    providerId: catalog?.selection?.providerId,
    language: catalog?.selection?.language,
  };
}

export function voiceMaxDuration(catalog: any): number {
  const value = Number(catalog?.maxDurationSeconds);
  return Number.isFinite(value) && value > 0 ? value : 60;
}

export function voiceMaxBytes(catalog: any): number {
  const value = Number(catalog?.maxAudioBytes);
  return Number.isFinite(value) && value > 0 ? value : 10 * 1024 * 1024;
}

/** 单声道浮点样本编码为 16 kHz PCM16 WAV。 */
export function encodeWave(samples: Float32Array): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, value: string): void => {
    for (let index = 0; index < value.length; index++) bytes[at + index] = value.charCodeAt(index);
  };
  text(0, 'RIFF');
  view.setUint32(4, bytes.length - 8, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let index = 0; index < samples.length; index++) {
    const value = Math.max(-1, Math.min(1, samples[index]));
    view.setInt16(44 + index * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true);
  }
  return bytes;
}

export function audioBase64(bytes: Uint8Array): string {
  let text = '';
  for (let index = 0; index < bytes.length; index += 8192) {
    text += String.fromCharCode(...bytes.subarray(index, index + 8192));
  }
  return btoa(text);
}

function stopTracks(stream: MediaStream | undefined): void {
  stream?.getTracks().forEach(track => {
    try {
      track.stop();
    } catch {
      // 忽略。
    }
  });
}

/** 一次麦克风采集：录音、重采样并输出 WAV。 */
export class VoiceRecording {
  private stream: MediaStream | undefined;
  private recorder: MediaRecorder | undefined;
  private context: AudioContext | undefined;
  private analyser: AnalyserNode | undefined;
  private readonly samples = new Float32Array(256);
  private chunks: Blob[] = [];
  private readonly lifetime = new AbortController();
  private disposal: Promise<void> | undefined;

  async start(): Promise<void> {
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new RecordingError('unavailable');
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: false,
      });
    } catch (error) {
      if (error instanceof DOMException) {
        if (error.name === 'NotAllowedError') throw new RecordingError('permission');
        if (error.name === 'NotFoundError' || error.name === 'OverconstrainedError') {
          throw new RecordingError('deviceMissing');
        }
      }
      throw error;
    }
    if (this.lifetime.signal.aborted) {
      stopTracks(stream);
      throw new RecordingError('cancelled');
    }
    this.stream = stream;
    try {
      this.context = new AudioContext();
      this.analyser = this.context.createAnalyser();
      this.analyser.fftSize = this.samples.length;
      this.context.createMediaStreamSource(stream).connect(this.analyser);
      this.recorder = new MediaRecorder(stream);
      this.recorder.ondataavailable = event => {
        if (!this.lifetime.signal.aborted && event.data.size > 0) this.chunks.push(event.data);
      };
      this.recorder.start();
    } catch (error) {
      await this.dispose();
      throw error;
    }
  }

  amplitude(): number {
    if (!this.analyser) return 0;
    this.analyser.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (const sample of this.samples) sum += sample * sample;
    return Math.sqrt(sum / this.samples.length);
  }

  async stop(maxDurationSeconds: number): Promise<Uint8Array> {
    const recorder = this.recorder;
    const context = this.context;
    if (!recorder || !context || recorder.state !== 'recording') {
      await this.dispose();
      throw new RecordingError('empty');
    }
    try {
      await new Promise<void>((resolve, reject) => {
        recorder.onstop = () => resolve();
        recorder.onerror = () => reject(new RecordingError('empty'));
        recorder.stop();
      });
      stopTracks(this.stream);
      const blob = new Blob(this.chunks, { type: recorder.mimeType });
      if (blob.size === 0) throw new RecordingError('empty');
      const decoded = await context.decodeAudioData(await blob.arrayBuffer());
      const seconds = Math.max(0.05, Math.min(decoded.duration, maxDurationSeconds));
      const offline = new OfflineAudioContext(1, Math.max(1, Math.floor(seconds * 16000)), 16000);
      const source = offline.createBufferSource();
      source.buffer = decoded;
      source.connect(offline.destination);
      source.start();
      const resampled = await offline.startRendering();
      return encodeWave(resampled.getChannelData(0));
    } finally {
      await this.dispose();
    }
  }

  dispose(): Promise<void> {
    if (!this.disposal) this.disposal = this.release();
    return this.disposal;
  }

  private async release(): Promise<void> {
    this.lifetime.abort();
    if (this.recorder?.state === 'recording') {
      try {
        this.recorder.stop();
      } catch {
        // 忽略。
      }
    }
    stopTracks(this.stream);
    this.stream = undefined;
    const context = this.context;
    this.context = undefined;
    this.analyser = undefined;
    this.chunks = [];
    try {
      if (context && context.state !== 'closed') await context.close();
    } catch {
      // 忽略关闭失败。
    }
  }
}
