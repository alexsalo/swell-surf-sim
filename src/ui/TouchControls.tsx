import React, { useRef, useState } from 'react';

interface TouchControlsProps {
  onStickChange: (steer: number, trim: number) => void;
  onPumpChange: (pressed: boolean) => void;
}

/**
 * Clean translucent mobile dual-control overlay (inspired by air-races.vercel.app):
 * - Left radial pad: Carve (left/right) + Drive/Stall (up/down)
 * - Right action pad: PUMP / AIR boost button
 */
export const TouchControls: React.FC<TouchControlsProps> = ({ onStickChange, onPumpChange }) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [pumpActive, setPumpActive] = useState(false);

  const updateStick = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.38;

    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }

    setKnob({ x: dx, y: dy });
    // X = steer (-1 left/trough .. +1 right/lip), Y inverted = trim (+1 forward .. -1 stall)
    onStickChange(dx / maxR, -dy / maxR);
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-5 z-30 flex items-end justify-between px-5 sm:px-8">
      {/* Left Rail & Trim Virtual Stick */}
      <div className="flex flex-col items-center gap-1.5">
        <div
          ref={padRef}
          className="pointer-events-auto relative h-32 w-32 rounded-full border border-white/25 bg-[#09151c]/55 backdrop-blur-md touch-none"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            pointerIdRef.current = e.pointerId;
            updateStick(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (pointerIdRef.current !== e.pointerId) return;
            updateStick(e.clientX, e.clientY);
          }}
          onPointerUp={(e) => {
            if (pointerIdRef.current !== e.pointerId) return;
            pointerIdRef.current = null;
            setKnob({ x: 0, y: 0 });
            onStickChange(0, 0);
          }}
          onPointerCancel={() => {
            pointerIdRef.current = null;
            setKnob({ x: 0, y: 0 });
            onStickChange(0, 0);
          }}
        >
          {/* Crosshair ring guides */}
          <div className="pointer-events-none absolute inset-4 rounded-full border border-dashed border-white/15" />
          <div className="pointer-events-none absolute left-1/2 top-2 -translate-x-1/2 text-[9px] font-semibold tracking-wider text-white/45">
            DRIVE
          </div>
          <div className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 text-[9px] font-semibold tracking-wider text-white/45">
            STALL
          </div>
          {/* Thumb knob */}
          <div
            className="pointer-events-none absolute left-1/2 top-1/2 h-11 w-11 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-cyan-300/80 bg-cyan-400/25 shadow-lg"
            style={{ transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))` }}
          />
        </div>
        <span className="font-display text-[10px] font-semibold tracking-[0.18em] text-white/65">
          CARVE · TRIM
        </span>
      </div>

      {/* Right Pump / Air Trigger */}
      <div className="flex flex-col items-center gap-1.5">
        <button
          type="button"
          className={`pointer-events-auto flex h-24 w-24 flex-col items-center justify-center rounded-full border-2 font-display text-xs font-bold tracking-wider transition-transform active:scale-95 touch-none ${
            pumpActive
              ? 'border-amber-300 bg-amber-400/35 text-white'
              : 'border-white/30 bg-[#09151c]/60 text-white/90 backdrop-blur-md'
          }`}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setPumpActive(true);
            onPumpChange(true);
          }}
          onPointerUp={() => {
            setPumpActive(false);
            onPumpChange(false);
          }}
          onPointerCancel={() => {
            setPumpActive(false);
            onPumpChange(false);
          }}
        >
          <span>PUMP</span>
          <span className="text-[10px] font-medium text-cyan-300">/ AIR</span>
        </button>
        <span className="font-display text-[10px] font-semibold tracking-[0.18em] text-white/65">
          BOOST
        </span>
      </div>
    </div>
  );
};
