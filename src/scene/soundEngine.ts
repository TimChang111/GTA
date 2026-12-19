/**
 * Procedural Web Audio engine for subtle electric/urban test car drive hum and tactile UI clicks.
 * Unlocked lazily on first user gesture; completely zero-asset.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private osc: OscillatorNode | null = null;
  private gain: GainNode | null = null;
  private muted = false;
  private running = false;

  public unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.value = 62;

      filter.type = 'lowpass';
      filter.frequency.value = 260;

      gain.gain.value = 0;

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start();

      this.ctx = ctx;
      this.osc = osc;
      this.gain = gain;
      this.running = true;
    } catch {
      // Ignore audio init errors in restricted environments
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.gain && this.ctx) {
      this.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    }
  }

  public updateEngine(speedMs: number, active: boolean): void {
    if (!this.running || !this.ctx || !this.osc || !this.gain) return;
    const now = this.ctx.currentTime;
    if (this.muted || !active) {
      this.gain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }
    const absSpeed = Math.abs(speedMs);
    const targetFreq = 64 + Math.min(absSpeed, 34) * 4.4;
    const targetGain = absSpeed > 0.25 ? Math.min(0.055, 0.012 + absSpeed * 0.0014) : 0.004;
    this.osc.frequency.setTargetAtTime(targetFreq, now, 0.08);
    this.gain.gain.setTargetAtTime(targetGain, now, 0.08);
  }

  public playClick(): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.045);
      gain.gain.setValueAtTime(0.04, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.055);
    } catch {
      // ignore
    }
  }

  public dispose(): void {
    try {
      this.osc?.stop();
      void this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
    this.osc = null;
    this.gain = null;
    this.running = false;
  }
}
