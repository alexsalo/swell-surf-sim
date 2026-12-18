import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Compass,
  Heart,
  Pause,
  Play,
  RotateCcw,
  Trophy,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import { SPOT_LIST, SPOTS, WAVE_SIZE_LIST } from '../config/spots';
import { SurfGame } from '../engine/SurfGame';
import type {
  CameraModeId,
  GameModeId,
  HudSnapshot,
  SpotId,
  WaveSizeId,
} from '../types';
import { TouchControls } from './TouchControls';

const CAMERA_LABELS: Record<CameraModeId, string> = {
  chase: 'CHASE',
  pov: 'BARREL POV',
  water: 'WATER CAM',
  drone: 'DRONE',
};

const GAME_MODES: { id: GameModeId; label: string; desc: string }[] = [
  { id: 'freesurf', label: 'Free Surf', desc: 'Endless rolling sets & flow' },
  { id: 'heat', label: 'WSL Heat', desc: '3-min heat · Top 2 waves / 20' },
  { id: 'barrel', label: 'Barrel Session', desc: 'Heavy hollow reef slabs' },
];

function parseInitialParams(): {
  spot: SpotId;
  size: WaveSizeId;
  mode: GameModeId;
  cam: CameraModeId;
  autostart: boolean;
} {
  const params = new URLSearchParams(window.location.search);
  const rawSpot = params.get('spot') as SpotId | null;
  const rawSize = params.get('size') as WaveSizeId | null;
  const rawMode = params.get('mode') as GameModeId | null;
  const rawCam = params.get('cam') as CameraModeId | null;

  return {
    spot: rawSpot && rawSpot in SPOTS ? rawSpot : 'teahupoo',
    size: rawSize && ['fun', 'overhead', 'heavy'].includes(rawSize) ? rawSize : 'heavy',
    mode: rawMode && ['freesurf', 'heat', 'barrel'].includes(rawMode) ? rawMode : 'barrel',
    cam: rawCam && ['chase', 'pov', 'water', 'drone'].includes(rawCam) ? rawCam : 'pov',
    autostart: params.get('autostart') === '1',
  };
}

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

export const App: React.FC = () => {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const gameRef = useRef<SurfGame | null>(null);
  const initial = useMemo(() => parseInitialParams(), []);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [isTouchDevice, setIsTouchDevice] = useState(false);

  useEffect(() => {
    const coarse = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    setIsTouchDevice(coarse);
  }, []);

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const game = new SurfGame(host, initial, (snapshot) => {
      setHud(snapshot);
    });
    gameRef.current = game;

    if (initial.autostart) {
      game.startSession(initial);
    }

    return () => {
      game.dispose();
      gameRef.current = null;
    };
  }, [initial]);

  const spot = hud ? SPOTS[hud.spotId] : SPOTS[initial.spot];

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#09151c]">
      {/* Fullscreen Three.js WebGL2 Canvas */}
      <div ref={canvasHostRef} className="absolute inset-0 h-full w-full" />

      {/* =====================================================================
          TITLE / SETUP OVERLAY (over live animated 3D ocean!)
          ===================================================================== */}
      {hud && !hud.started && (
        <div className="fixed inset-0 z-20 flex flex-col justify-between bg-gradient-to-b from-[#061117]/60 via-[#061117]/20 to-[#061117]/82 p-5 sm:p-8 overflow-y-auto">
          {/* Top Brand Bar */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-400/20 border border-cyan-300/35 text-cyan-200">
                <Waves className="h-5 w-5" />
              </div>
              <div>
                <div className="font-display text-lg font-bold tracking-[0.2em] text-white leading-none">
                  SWELL
                </div>
                <div className="text-[11px] font-medium tracking-wider text-white/60">
                  3D SURF SIMULATOR
                </div>
              </div>
            </div>
            <div className="hud-pill hidden sm:flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs text-white/80">
              <Compass className="h-3.5 w-3.5 text-cyan-300" />
              <span>
                {spot.name} · {spot.location}
              </span>
            </div>
          </div>

          {/* Center-Bottom Launch Card */}
          <div className="mx-auto my-auto w-full max-w-3xl py-4">
            <div className="mb-5 text-center">
              <h1 className="font-display text-4xl sm:text-6xl font-bold tracking-tight text-white drop-shadow-lg">
                READ THE WALL. OWN THE POCKET.
              </h1>
              <p className="mx-auto mt-2 max-w-xl text-sm sm:text-base text-white/80 drop-shadow">
                {spot.tagline}
              </p>
            </div>

            <div className="hud-glass rounded-2xl p-4 sm:p-6 shadow-2xl space-y-5">
              {/* Row 1: Surf Break Selector */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-display text-xs font-semibold uppercase tracking-[0.18em] text-cyan-200/90">
                    1 · Choose Break
                  </span>
                  <span className="text-[11px] text-white/50">Live 3D preview behind menu</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {SPOT_LIST.map((s) => {
                    const active = hud.spotId === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => gameRef.current?.setSpot(s.id)}
                        className={`rounded-xl border px-3.5 py-3 text-left transition-all cursor-pointer ${
                          active
                            ? 'border-cyan-300 bg-cyan-400/20 text-white shadow-md'
                            : 'border-white/12 bg-white/5 text-white/75 hover:bg-white/10'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-display text-sm font-bold tracking-wide">
                            {s.name}
                          </span>
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-cyan-200/80">
                            {s.id === 'trestles' ? 'Carve' : s.id === 'teahupoo' ? 'Slab' : 'Reef'}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-white/60">{s.location}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Row 2: Wave Size + Mode */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <span className="mb-2 block font-display text-xs font-semibold uppercase tracking-[0.18em] text-cyan-200/90">
                    2 · Swell Size
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {WAVE_SIZE_LIST.map((sz) => {
                      const active = hud.waveSize === sz.id;
                      return (
                        <button
                          key={sz.id}
                          type="button"
                          onClick={() => gameRef.current?.setWaveSize(sz.id)}
                          className={`rounded-xl border px-2.5 py-2 text-center transition-all cursor-pointer ${
                            active
                              ? 'border-amber-300/90 bg-amber-400/20 text-white'
                              : 'border-white/12 bg-white/5 text-white/75 hover:bg-white/10'
                          }`}
                        >
                          <div className="font-display text-xs font-bold">{sz.label}</div>
                          <div className="font-mono-num text-[10px] text-white/60">{sz.rangeFt}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <span className="mb-2 block font-display text-xs font-semibold uppercase tracking-[0.18em] text-cyan-200/90">
                    3 · Session Mode
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {GAME_MODES.map((m) => {
                      const active = hud.gameMode === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => gameRef.current?.setGameMode(m.id)}
                          className={`rounded-xl border px-2 py-2 text-center transition-all cursor-pointer ${
                            active
                              ? 'border-cyan-300 bg-cyan-400/20 text-white'
                              : 'border-white/12 bg-white/5 text-white/75 hover:bg-white/10'
                          }`}
                        >
                          <div className="font-display text-xs font-bold">{m.label}</div>
                          <div className="mt-0.5 text-[10px] leading-tight text-white/60 hidden sm:block">
                            {m.id === 'heat' ? 'Top 2 / 20' : m.id === 'barrel' ? 'Heavy Tubes' : 'Endless'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Row 3: Camera + Paddle Out CTA */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1 border-t border-white/10">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-white/55">
                    Cam:
                  </span>
                  {(Object.keys(CAMERA_LABELS) as CameraModeId[]).map((cm) => (
                    <button
                      key={cm}
                      type="button"
                      onClick={() => gameRef.current?.setCameraMode(cm)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                        hud.cameraMode === cm
                          ? 'bg-white text-[#09151c]'
                          : 'bg-white/10 text-white/75 hover:bg-white/20'
                      }`}
                    >
                      {CAMERA_LABELS[cm]}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => gameRef.current?.startSession()}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-teal-300 px-7 py-3.5 font-display text-sm font-bold tracking-[0.16em] text-[#051821] shadow-lg shadow-cyan-500/25 transition-transform hover:scale-[1.02] active:scale-[0.98] cursor-pointer"
                >
                  <Play className="h-4 w-4 fill-current" />
                  PADDLE OUT
                </button>
              </div>
            </div>

            {/* Compact Controls Key */}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-xs text-white/70">
              <span>
                <strong className="text-white">A / D</strong> or <strong className="text-white">← / →</strong> Carve trough / lip
              </span>
              <span>
                <strong className="text-white">W / S</strong> Drive / Stall into barrel
              </span>
              <span>
                <strong className="text-white">Space</strong> Pump speed / Pop Air off lip
              </span>
              <span>
                <strong className="text-white">C</strong> Switch Camera
              </span>
            </div>
          </div>

          <div className="text-center text-[11px] text-white/45">
            Pro tip: Drop low to the trough (A), carve hard up into the pocket (D), then snap back down (A) or stall (S) into the tube.
          </div>
        </div>
      )}

      {/* =====================================================================
          IN-GAME MINIMAL SPORTS-WATCH TELEMETRY & CIRCULAR BARREL RADAR
          ===================================================================== */}
      {hud && hud.started && (
        <>
          {/* Top Bar */}
          <div className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-start justify-between p-4 sm:p-6">
            {/* Top-Left: Feather-light floating spot & WSL score (no heavy box!) */}
            <div className="pointer-events-auto flex flex-col gap-2">
              <div className="flex flex-col drop-shadow-[0_2px_10px_rgba(0,0,0,0.65)]">
                <div className="flex items-center gap-2.5">
                  <Waves className="h-3.5 w-3.5 text-amber-300" />
                  <span className="font-display text-xs font-bold uppercase tracking-[0.2em] text-white">
                    {spot.name}
                  </span>
                  <span className="text-white/35">·</span>
                  <span className="font-mono-num text-xs font-semibold text-white/90">
                    {hud.waveHeightFt.toFixed(1)} FT
                  </span>
                  <span className="text-white/35">·</span>
                  <span className="text-[11px] font-semibold tracking-wider text-amber-200/95">
                    {hud.sectionHint}
                  </span>
                </div>

                {/* Live Wave Score + Best / Heat Total */}
                <div className="mt-1.5 flex items-baseline gap-4">
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-mono-num text-3xl font-bold leading-none text-white">
                      {hud.currentWaveScore.toFixed(2)}
                    </span>
                    <span className="text-[10px] font-semibold uppercase tracking-widest text-white/65">
                      PTS
                    </span>
                  </div>

                  {hud.heat.active ? (
                    <div className="flex items-center gap-1.5 text-xs text-amber-200">
                      <Trophy className="h-3.5 w-3.5 text-amber-300" />
                      <span className="font-mono-num font-bold text-white">
                        {hud.heat.topTwoTotal.toFixed(2)}/{hud.heat.targetScore.toFixed(0)}
                      </span>
                      <span className="font-mono-num text-white/75">
                        ({formatClock(hud.heat.timeRemaining)})
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-baseline gap-1.5 text-xs text-white/70">
                      <span className="text-[10px] uppercase tracking-wider">BEST</span>
                      <span className="font-mono-num font-bold text-cyan-200">
                        {hud.bestWaveScore.toFixed(2)}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Active Barrel Tube Timer */}
              {hud.inBarrel && (
                <div className="inline-flex w-fit items-center gap-2 rounded-full border border-emerald-300/55 bg-emerald-500/20 px-3 py-0.5 backdrop-blur-md">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-300" />
                  <span className="font-display text-[11px] font-bold tracking-[0.18em] text-emerald-100">
                    IN THE BARREL
                  </span>
                  <span className="font-mono-num text-xs font-bold text-white">
                    {hud.barrelTime.toFixed(1)}s
                  </span>
                </div>
              )}

              {/* Maneuver Callout Feed */}
              <div className="flex flex-col gap-1">
                {hud.maneuvers.slice(0, 3).map((m, idx) => (
                  <div
                    key={m.id}
                    className={`inline-flex w-fit items-center gap-2 rounded-full border px-2.5 py-0.5 text-[11px] backdrop-blur-md transition-opacity ${
                      idx === 0
                        ? m.quality === 'epic'
                          ? 'border-amber-300/60 bg-amber-500/20 text-amber-100'
                          : 'border-white/20 bg-black/25 text-white'
                        : 'border-white/10 bg-black/15 text-white/60 opacity-75'
                    }`}
                  >
                    <span className="font-display font-bold tracking-wider">{m.name}</span>
                    {m.detail && <span className="text-[10px] text-white/70">{m.detail}</span>}
                    <span className="font-mono-num font-bold text-cyan-300">
                      +{m.points.toFixed(1)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Top-Right: Ultra-clean minimal glass action pills */}
            <div className="pointer-events-auto flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => gameRef.current?.cycleCamera()}
                title="Switch Camera (C)"
                className="flex h-9 items-center gap-1.5 rounded-full border border-white/15 bg-black/20 px-3 text-[11px] font-semibold text-white/95 backdrop-blur-md hover:bg-white/15 cursor-pointer"
              >
                <Camera className="h-3.5 w-3.5 text-amber-300" />
                <span className="hidden sm:inline font-display tracking-wider">
                  {CAMERA_LABELS[hud.cameraMode]}
                </span>
              </button>

              <button
                type="button"
                onClick={() => gameRef.current?.nextWave('next')}
                title="Catch Next Wave (R)"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/20 text-white/90 backdrop-blur-md hover:bg-white/15 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={() => gameRef.current?.toggleMute()}
                title="Toggle Audio (M)"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/20 text-white/90 backdrop-blur-md hover:bg-white/15 cursor-pointer"
              >
                {hud.muted ? <VolumeX className="h-3.5 w-3.5 text-white/55" /> : <Volume2 className="h-3.5 w-3.5" />}
              </button>

              <button
                type="button"
                onClick={() => gameRef.current?.togglePause()}
                title="Pause / Menu (P)"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/20 text-white/90 backdrop-blur-md hover:bg-white/15 cursor-pointer"
              >
                {hud.paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          {/* Center Notification: Wipeout or Last Wave Score Banner */}
          {hud.phase === 'wipeout' && (
            <div className="pointer-events-none fixed inset-x-0 top-1/3 z-20 flex justify-center">
              <div className="hud-glass rounded-2xl border-rose-400/40 px-6 py-3 text-center">
                <div className="font-display text-2xl font-bold tracking-[0.2em] text-rose-200">
                  WIPEOUT
                </div>
                <div className="mt-0.5 text-xs text-white/70">Paddling back out for next set wave…</div>
              </div>
            </div>
          )}

          {hud.lastWaveSummary && hud.phase !== 'wipeout' && (
            <div className="pointer-events-none fixed inset-x-0 top-24 z-20 flex justify-center px-4">
              <div className="hud-glass flex items-center gap-4 rounded-2xl border-cyan-300/35 px-5 py-2.5 shadow-xl">
                <div>
                  <div className="font-display text-[10px] font-bold uppercase tracking-[0.2em] text-cyan-300">
                    {hud.lastWaveSummary.verdict}
                  </div>
                  <div className="text-xs text-white/75">
                    {hud.lastWaveSummary.maneuverCount} turns · Top {hud.lastWaveSummary.topSpeedKt} kt
                    {hud.lastWaveSummary.longestBarrel > 0.7
                      ? ` · ${hud.lastWaveSummary.longestBarrel.toFixed(1)}s barrel`
                      : ''}
                  </div>
                </div>
                <div className="font-mono-num text-3xl font-bold text-white">
                  {hud.lastWaveSummary.score.toFixed(2)}
                </div>
              </div>
            </div>
          )}

          {/* Bottom Sports-Watch Telemetry & Circular Wave-Pocket Radar (Desktop) */}
          {!isTouchDevice && (
            <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex items-end justify-between p-4 sm:p-6">
              {/* Bottom-Left: RIDGE-style Live Heart Rate / Adrenaline BPM + Speed */}
              <div className="flex items-end gap-5 drop-shadow-[0_2px_10px_rgba(0,0,0,0.75)]">
                <div>
                  <div className="flex items-center gap-1.5">
                    <Heart
                      className={`h-3.5 w-3.5 ${
                        hud.inBarrel ? 'animate-pulse text-rose-400 fill-rose-400' : 'text-amber-300 fill-amber-300/80'
                      }`}
                    />
                    <span className="font-mono-num text-2xl font-bold leading-none text-white">
                      {hud.bpm}
                    </span>
                    <span className="text-[10px] font-semibold uppercase tracking-widest text-white/65">
                      BPM
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5">
                    <span className="text-[10px] font-medium tracking-wider text-white/70">
                      {hud.inBarrel
                        ? 'Zone 4 · Peak Barrel'
                        : hud.pocketProximity > 0.7
                          ? 'Zone 3 · In Pocket'
                          : 'Zone 2 · Carving'}
                    </span>
                  </div>
                </div>

                <div className="h-8 w-px bg-white/20" />

                <div>
                  <div className="flex items-baseline gap-1">
                    <span className="font-mono-num text-2xl font-bold leading-none text-white">
                      {hud.speedKnots}
                    </span>
                    <span className="text-[10px] font-semibold uppercase tracking-widest text-white/65">
                      KT
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <div className="h-1 w-20 overflow-hidden rounded-full bg-white/20">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-amber-300 via-cyan-300 to-emerald-300 transition-all duration-100"
                        style={{ width: `${Math.round(hud.pocketProximity * 100)}%` }}
                      />
                    </div>
                    <span className="font-mono-num text-[10px] text-white/75">
                      {Math.round(hud.pocketProximity * 100)}%
                    </span>
                  </div>
                </div>
              </div>

              {/* Center-Bottom: Subtle minimal controls hint */}
              <div className="hidden lg:flex items-center gap-4 text-[11px] text-white/65 drop-shadow-[0_1px_6px_rgba(0,0,0,0.8)]">
                <span>
                  <strong className="text-white/95">A/D</strong> Carve
                </span>
                <span>
                  <strong className="text-white/95">W/S</strong> Drive / Stall
                </span>
                <span>
                  <strong className="text-white/95">Space</strong> Pump / Air
                </span>
                <span>
                  <strong className="text-white/95">C</strong> Cam
                </span>
                <span>
                  <strong className="text-white/95">R</strong> Next
                </span>
              </div>

              {/* Bottom-Right: Translucent Circular Wave-Pocket / Barrel Radar (RIDGE-inspired!) */}
              <div className="relative h-24 w-24 rounded-full border border-white/20 bg-black/25 backdrop-blur-md shadow-lg">
                <svg viewBox="0 0 100 100" className="h-full w-full">
                  {/* Subtle compass ticks */}
                  <circle cx="50" cy="50" r="46" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
                  <line x1="50" y1="6" x2="50" y2="94" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
                  <line x1="6" y1="50" x2="94" y2="50" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />

                  {/* Whitewater danger zone behind curl (left side) */}
                  <path
                    d="M 10 24 Q 26 48 16 82 L 8 68 A 46 46 0 0 1 10 24 Z"
                    fill="rgba(255,255,255,0.18)"
                  />

                  {/* Glowing emerald barrel sweet spot arc */}
                  <path
                    d="M 24 38 Q 48 34 72 44 Q 56 62 24 58 Z"
                    fill={hud.inBarrel ? 'rgba(52, 211, 153, 0.36)' : 'rgba(45, 212, 191, 0.22)'}
                    stroke="rgba(94, 234, 212, 0.55)"
                    strokeWidth="1"
                  />

                  {/* Wave crest line sweeping down the line */}
                  <path
                    d="M 12 34 Q 48 28 90 42"
                    fill="none"
                    stroke="rgba(255, 214, 150, 0.65)"
                    strokeWidth="1.5"
                    strokeDasharray="3 2"
                  />

                  {/* Live Surfer Marker + Heading Arrow */}
                  {(() => {
                    const sx = 50 + hud.radarX * 34;
                    const sy = 76 - hud.radarU * 48;
                    const deg = (-hud.radarHeading * 180) / Math.PI;
                    return (
                      <g transform={`translate(${sx.toFixed(1)}, ${sy.toFixed(1)}) rotate(${deg.toFixed(1)})`}>
                        <circle
                          r={hud.inBarrel ? 6.5 : 5}
                          fill={hud.inBarrel ? 'rgba(52,211,153,0.35)' : 'rgba(251,191,36,0.28)'}
                        />
                        <polygon points="6,0 -4,-3.5 -2,0 -4,3.5" fill="#ffffff" />
                      </g>
                    );
                  })()}
                </svg>
                <div className="pointer-events-none absolute inset-x-0 bottom-1.5 text-center font-display text-[8px] font-bold tracking-[0.2em] text-white/55">
                  POCKET
                </div>
              </div>
            </div>
          )}

          {/* Mobile Touch Controls */}
          {isTouchDevice && !hud.paused && !hud.heat.finished && (
            <TouchControls
              onStickChange={(steer, trim) => gameRef.current?.setTouchInput(steer, trim)}
              onPumpChange={(pressed) => gameRef.current?.triggerTouchPump(pressed)}
            />
          )}

          {/* Pause Overlay */}
          {hud.paused && !hud.heat.finished && (
            <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#061117]/75 p-4 backdrop-blur-sm">
              <div className="hud-glass w-full max-w-sm rounded-2xl p-6 text-center shadow-2xl">
                <h2 className="font-display text-2xl font-bold tracking-[0.18em] text-white">
                  PAUSED
                </h2>
                <p className="mt-1 text-xs text-white/65">
                  {spot.name} · Best wave {hud.bestWaveScore.toFixed(2)}
                </p>

                {/* Quick Spot Switcher */}
                <div className="mt-4 flex justify-center gap-2">
                  {SPOT_LIST.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => gameRef.current?.setSpot(s.id)}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                        hud.spotId === s.id
                          ? 'bg-cyan-400/25 text-cyan-200 border border-cyan-300/60'
                          : 'bg-white/8 text-white/70 hover:bg-white/15'
                      }`}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>

                <div className="mt-6 flex flex-col gap-2.5">
                  <button
                    type="button"
                    onClick={() => gameRef.current?.togglePause()}
                    className="rounded-xl bg-cyan-400 px-5 py-3 font-display text-sm font-bold tracking-wider text-[#06161f] cursor-pointer"
                  >
                    RESUME SESSION
                  </button>
                  <button
                    type="button"
                    onClick={() => gameRef.current?.returnToMenu()}
                    className="rounded-xl border border-white/15 bg-white/8 px-5 py-2.5 text-xs font-semibold text-white/85 hover:bg-white/15 cursor-pointer"
                  >
                    CHANGE SPOT / MODE
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* WSL Heat Finished Summary */}
          {hud.heat.finished && (
            <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#061117]/80 p-4 backdrop-blur-md">
              <div className="hud-glass w-full max-w-md rounded-2xl p-6 text-center shadow-2xl">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-400/20 text-amber-300">
                  <Trophy className="h-6 w-6" />
                </div>
                <div className="font-display text-xs font-bold uppercase tracking-[0.2em] text-cyan-300">
                  HEAT HORN · {spot.name}
                </div>
                <h2 className="mt-1 font-display text-3xl font-bold text-white">
                  {hud.heat.won ? 'HEAT VICTORY!' : 'HEAT COMPLETE'}
                </h2>
                <div className="mt-4 rounded-xl bg-white/5 p-4">
                  <div className="text-xs uppercase tracking-wider text-white/55">
                    Top 2 Wave Total (Target {hud.heat.targetScore.toFixed(1)})
                  </div>
                  <div className="mt-1 font-mono-num text-4xl font-bold text-white">
                    {hud.heat.topTwoTotal.toFixed(2)}{' '}
                    <span className="text-base text-white/50">/ 20.00</span>
                  </div>
                  <div className="mt-2 flex justify-center gap-3 text-xs font-mono-num text-cyan-200">
                    <span>Wave 1: {(hud.heat.waveScores[0] ?? 0).toFixed(2)}</span>
                    <span>·</span>
                    <span>Wave 2: {(hud.heat.waveScores[1] ?? 0).toFixed(2)}</span>
                  </div>
                </div>
                <div className="mt-5 flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => gameRef.current?.startSession({ mode: 'heat' })}
                    className="flex-1 rounded-xl bg-cyan-400 px-4 py-3 font-display text-sm font-bold tracking-wider text-[#06161f] cursor-pointer"
                  >
                    SURF AGAIN
                  </button>
                  <button
                    type="button"
                    onClick={() => gameRef.current?.returnToMenu()}
                    className="flex-1 rounded-xl border border-white/15 bg-white/8 px-4 py-3 text-xs font-semibold text-white/85 hover:bg-white/15 cursor-pointer"
                  >
                    LINEUP MENU
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
