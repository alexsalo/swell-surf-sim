import { useRef, useState } from 'react';

export function TouchControls({
  onStickChange,
  onPumpChange,
}: {
  onStickChange: (x: number, y: number) => void;
  onPumpChange: (held: boolean) => void;
}) {
  const id = useRef(-1);
  const [pos, set] = useState([0, 0]);
  function move(e: React.PointerEvent) {
    if (e.pointerId !== id.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left - rect.width / 2,
      y = e.clientY - rect.top - rect.height / 2;
    const scale = Math.max(rect.width * 0.34, Math.hypot(x, y));
    set([x / scale, y / scale]);
    onStickChange(x / scale, -y / scale);
  }
  return (
    <div className="touch">
      <div
        onPointerDown={(e) => {
          id.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          move(e);
        }}
        onPointerMove={move}
        onLostPointerCapture={(e) => {
          if (id.current === e.pointerId) {
            id.current = -1;
            set([0, 0]);
            onStickChange(0, 0);
          }
        }}
      >
        <i
          style={{ left: 50 + pos[0] * 34 + '%', top: 50 + pos[1] * 34 + '%' }}
        />
      </div>
      <button
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          onPumpChange(true);
        }}
        onLostPointerCapture={() => onPumpChange(false)}
      >
        Pump
        <br />/ Air
      </button>
    </div>
  );
}
