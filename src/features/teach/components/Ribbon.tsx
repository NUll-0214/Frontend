import { useEffect, useRef, useState } from "react";
import s from "../teach.module.css";

type Who = "z" | "s" | null;
interface Sample {
  who: Who;
  amp: number;
}

const STEP_MS = 80;
const MIN_SAMPLES = 440; // 약 35초. 그보다 길어지면 전체를 눌러 담는다

export interface RibbonMark {
  id: string;
  label: string;
}

/**
 * 말의 모양. 누가 언제 얼마나 크게 말했고 어디서 멈췄는지를 그대로 그린다.
 * 판정이 아니라 그림이다: 숫자 점수로 바꾸지 않는다.
 */
export function Ribbon({ getLevel, who, running, marks, runKey }: { getLevel: () => number; who: Who; running: boolean; marks: RibbonMark[]; runKey: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const samples = useRef<Sample[]>([]);
  const whoRef = useRef<Who>(who);
  whoRef.current = who;
  const stamped = useRef(new Map<string, number>());
  const [pins, setPins] = useState<Array<RibbonMark & { at: number }>>([]);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    samples.current = [];
    stamped.current = new Map();
    setPins([]);
    setSeconds(0);
  }, [runKey]);

  // 필기가 생긴 순간을 띠 위에 꽂는다
  useEffect(() => {
    let added = false;
    for (const m of marks) {
      if (!stamped.current.has(m.id)) {
        stamped.current.set(m.id, samples.current.length);
        added = true;
      }
    }
    if (added) setPins(marks.map((m) => ({ ...m, at: stamped.current.get(m.id) ?? 0 })));
  }, [marks]);

  useEffect(() => {
    if (!running) return;
    const iv = window.setInterval(() => {
      const w = whoRef.current;
      samples.current.push({ who: w, amp: w ? Math.min(1, getLevel()) : 0 });
      if (samples.current.length % 12 === 0) setSeconds(Math.floor((samples.current.length * STEP_MS) / 1000));
    }, STEP_MS);
    return () => window.clearInterval(iv);
  }, [running, getLevel, runKey]);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const c = canvas.current;
      if (c) paint(c, samples.current);
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  const total = Math.max(MIN_SAMPLES, samples.current.length);
  return (
    <div className={s.band}>
      <div className={s.bandLabel}>
        <span>
          <b>말의 모양</b>
          <i style={{ background: "#fff" }} />
          학생
          <i style={{ background: "#7C9BFF" }} />
          쫑이
        </span>
        <span>{seconds}초</span>
      </div>
      <div className={s.rib}>
        {pins.map((p) => (
          <span key={p.id} className={s.pin} style={{ left: `${Math.min(97, Math.max(3, (p.at / total) * 100))}%` }}>
            {p.label}
          </span>
        ))}
        <canvas ref={canvas} className={s.ribCanvas} />
      </div>
    </div>
  );
}

function paint(c: HTMLCanvasElement, data: Sample[]) {
  const dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth;
  const h = c.clientHeight;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  }
  const g = c.getContext("2d");
  if (!g) return;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const mid = h / 2;
  const total = Math.max(MIN_SAMPLES, data.length);
  const dx = w / total;
  g.fillStyle = "rgba(255,255,255,.18)";
  g.fillRect(0, mid - 0.5, w, 1);

  const amp = (i: number) => {
    const a = data[i - 1]?.amp ?? 0;
    const b = data[i]?.amp ?? 0;
    const d = data[i + 1]?.amp ?? 0;
    return (a + b * 2 + d) / 4;
  };
  const QUIET = 0.06;
  let i = 0;
  while (i < data.length) {
    const who = data[i]!.who;
    if (!who || data[i]!.amp < QUIET) {
      i++;
      continue;
    }
    let j = i;
    while (j < data.length && data[j]!.who === who && data[j]!.amp >= QUIET) j++;
    const top: Array<[number, number]> = [[(i - 0.9) * dx, mid]];
    for (let k = i; k < j; k++) {
      const edge = Math.min(1, (k - i + 1) / 3, (j - k) / 3); // 말머리와 말끝은 둥글게
      top.push([k * dx, mid - Math.max(1.5, amp(k) * edge * (mid - 4))]);
    }
    top.push([(j - 0.1) * dx, mid]);
    g.beginPath();
    g.moveTo(top[0]![0], mid);
    curve(g, top);
    curve(g, top.map(([x, y]): [number, number] => [x, 2 * mid - y]).reverse());
    g.closePath();
    g.fillStyle = who === "z" ? "#7C9BFF" : "#fff";
    g.fill();
    i = j;
  }
  if (data.length) {
    const x = data.length * dx;
    g.fillStyle = "#FFE066";
    g.shadowColor = "#FFE066";
    g.shadowBlur = 10;
    g.fillRect(x, 2, 2, h - 4);
    g.shadowBlur = 0;
  }
}

function curve(g: CanvasRenderingContext2D, pts: Array<[number, number]>) {
  for (let k = 0; k < pts.length - 1; k++) {
    const [x0, y0] = pts[k]!;
    const [x1, y1] = pts[k + 1]!;
    g.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
  }
  const last = pts[pts.length - 1]!;
  g.lineTo(last[0], last[1]);
}
