/**
 * Real WebGL Canvas video recorder (MediaRecorder -> .webm) and PNG frame snapshot helper.
 */

export interface RecordingState {
  active: boolean;
  elapsedS: number;
  lastSavedUrl: string | null;
  lastSavedName: string | null;
  supported: boolean;
  error: string | null;
}

function pickMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function triggerDownload(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export class StudioRecorder {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private active = false;
  private lastSavedUrl: string | null = null;
  private lastSavedName: string | null = null;
  private error: string | null = null;
  private timerId = 0;
  private onUpdate: ((state: RecordingState) => void) | null = null;

  public isSupported(): boolean {
    if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') return false;
    const proto = HTMLCanvasElement.prototype as unknown as { captureStream?: unknown };
    return typeof proto.captureStream === 'function';
  }

  public setListener(cb: ((state: RecordingState) => void) | null): void {
    this.onUpdate = cb;
  }

  public getState(): RecordingState {
    return {
      active: this.active,
      elapsedS: this.active ? Math.max(0, (performance.now() - this.startedAt) * 0.001) : 0,
      lastSavedUrl: this.lastSavedUrl,
      lastSavedName: this.lastSavedName,
      supported: this.isSupported(),
      error: this.error,
    };
  }

  private emit(): void {
    this.onUpdate?.(this.getState());
  }

  public start(canvas: HTMLCanvasElement, label = 'camera-mode'): boolean {
    if (this.active) return true;
    this.error = null;
    if (!this.isSupported()) {
      this.error = 'Canvas recording is not supported in this browser.';
      this.emit();
      return false;
    }

    try {
      const stream = canvas.captureStream(30);
      const mime = pickMimeType();
      const opts: MediaRecorderOptions = mime
        ? { mimeType: mime, videoBitsPerSecond: 6_000_000 }
        : { videoBitsPerSecond: 6_000_000 };
      const recorder = new MediaRecorder(stream, opts);
      this.stream = stream;
      this.recorder = recorder;
      this.chunks = [];
      this.startedAt = performance.now();
      this.active = true;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) this.chunks.push(ev.data);
      };

      recorder.onstop = () => {
        const type = mime || 'video/webm';
        const ext = type.includes('mp4') ? 'mp4' : 'webm';
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const filename = `ptr9ct-${label}-${stamp}.${ext}`;
        const blob = new Blob(this.chunks, { type });
        if (this.lastSavedUrl) URL.revokeObjectURL(this.lastSavedUrl);
        const url = URL.createObjectURL(blob);
        this.lastSavedUrl = url;
        this.lastSavedName = filename;
        this.chunks = [];
        if (this.stream) {
          this.stream.getTracks().forEach((t) => t.stop());
          this.stream = null;
        }
        this.recorder = null;
        this.active = false;
        window.clearInterval(this.timerId);
        this.timerId = 0;
        triggerDownload(url, filename);
        this.emit();
      };

      recorder.onerror = () => {
        this.error = 'Recording encountered an error.';
        this.stop();
      };

      recorder.start(250);
      this.timerId = window.setInterval(() => this.emit(), 250);
      this.emit();
      return true;
    } catch {
      this.error = 'Could not start recording on this canvas.';
      this.active = false;
      this.emit();
      return false;
    }
  }

  public stop(): void {
    if (!this.active || !this.recorder) return;
    try {
      if (this.recorder.state !== 'inactive') {
        this.recorder.stop();
      }
    } catch {
      this.active = false;
      window.clearInterval(this.timerId);
      this.timerId = 0;
      this.emit();
    }
  }

  public downloadLast(): void {
    if (this.lastSavedUrl && this.lastSavedName) {
      triggerDownload(this.lastSavedUrl, this.lastSavedName);
    }
  }

  public captureSnapshot(canvas: HTMLCanvasElement, label = 'snapshot'): boolean {
    try {
      const dataUrl = canvas.toDataURL('image/png');
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      triggerDownload(dataUrl, `ptr9ct-${label}-${stamp}.png`);
      return true;
    } catch {
      this.error = 'Could not capture PNG snapshot.';
      this.emit();
      return false;
    }
  }

  public dispose(): void {
    window.clearInterval(this.timerId);
    this.timerId = 0;
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.stop();
      } catch {
        // ignore teardown errors
      }
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.lastSavedUrl) {
      URL.revokeObjectURL(this.lastSavedUrl);
      this.lastSavedUrl = null;
    }
    this.onUpdate = null;
  }
}
