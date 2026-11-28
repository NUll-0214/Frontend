/**
 * 소리 크기 표본(시각, RMS)을 받아 "말한 구간" 목록으로 바꾼다. 순수 로직이라 테스트한다.
 * - threshold: 이 값 이상이면 소리가 난 것으로 본다
 * - hangoverMs: 이만큼 조용해야 구간을 닫는다(말 사이 짧은 숨은 같은 구간)
 * - minSegmentMs: 이보다 짧은 구간은 잡음으로 버린다
 */
export class SegmentAccumulator {
  active = false;
  private segments: Array<[number, number]> = [];
  private openStart: number | null = null;
  private lastLoud = 0;
  private lastSampleLoud = false;

  constructor(private readonly opts: { threshold: number; hangoverMs: number; minSegmentMs: number }) {}

  reset() {
    this.segments = [];
    this.openStart = null;
    this.lastLoud = 0;
    this.lastSampleLoud = false;
    this.active = false;
  }

  push(atMs: number, rms: number) {
    this.lastSampleLoud = rms >= this.opts.threshold;
    if (this.lastSampleLoud) {
      if (this.openStart === null) this.openStart = atMs;
      this.lastLoud = atMs;
    } else if (this.openStart !== null && atMs - this.lastLoud > this.opts.hangoverMs) {
      this.close(this.lastLoud);
    }
  }

  finish(atMs: number): Array<[number, number]> {
    // 끝나는 순간에도 말하고 있었다면 종료 시각까지, 이미 조용해졌다면 마지막 소리까지.
    if (this.openStart !== null) this.close(this.lastSampleLoud ? atMs : this.lastLoud);
    this.active = false;
    return this.segments.map(([a, b]) => [Math.round(a), Math.round(b)]);
  }

  private close(end: number) {
    const start = this.openStart as number;
    if (end - start >= this.opts.minSegmentMs) this.segments.push([start, end]);
    this.openStart = null;
  }
}
