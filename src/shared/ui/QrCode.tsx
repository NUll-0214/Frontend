import { useEffect, useState } from "react";
import QRCode from "qrcode";

/** 주소를 QR(SVG)로 그린다. 휴대폰 카메라로 찍기 쉽게 여백을 둔다. */
export function QrCode({ value, size = 168, label }: { value: string; size?: number; label: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    QRCode.toString(value, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#18202C", light: "#FFFFFF" } })
      .then((s) => alive && setSvg(s))
      .catch(() => alive && setSvg(null));
    return () => {
      alive = false;
    };
  }, [value]);
  return (
    <div
      role="img"
      aria-label={label}
      style={{ width: size, height: size, lineHeight: 0 }}
      dangerouslySetInnerHTML={svg ? { __html: svg } : undefined}
    />
  );
}

/** PC를 localhost 로 열었다면 휴대폰은 그 주소에 닿지 못한다. 네트워크 주소로 열라고 알려준다. */
export function isLoopbackHost(): boolean {
  return ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);
}
