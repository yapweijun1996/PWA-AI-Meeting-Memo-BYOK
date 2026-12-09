import { useMemo } from "react";
import { qrPath } from "../../multidevice/qr";

export function QrCode({ text, label }: { text: string; label: string }) {
  const { path, size } = useMemo(() => qrPath(text), [text]);
  return (
    <svg className="qr-code" viewBox={`-2 -2 ${size + 4} ${size + 4}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect x={-2} y={-2} width={size + 4} height={size + 4} className="qr-code-bg" />
      <path d={path} className="qr-code-modules" />
    </svg>
  );
}
