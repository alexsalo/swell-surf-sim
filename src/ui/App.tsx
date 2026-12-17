import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Compass,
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
    spot: rawSpot && rawSpot in SPOTS ? rawSpot : 'uluwatu',
    size: rawSize && ['fun', 'overhead', 'heavy'].includes(rawSize) ? rawSize : 'overhead',
    mode: rawMode && ['freesurf', 'heat', 'barrel'].includes(rawMode) ? rawMode : 'freesurf',
    cam: rawCam && ['chase', 'pov', 'water', 'drone'].includes(rawCam) ? rawCam : 'chase',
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

      {/* Subtle Barrel Vision Vignette when tucked inside the hollow tube */}
      {hud?.started && hud.barrelIntensity > 0.04 && (
        <div
          className="pointer-events-none fixed inset-0 z-10 transition-opacity duration-150"
          style={{
            opacity: Math.min(0.85, hud.barrelIntensity * 0.85),
            background:
              'radial-gradient(ellipse at 50% 50%, rgba(16, 185, 165, 0) 44%, rgba(6, 78, 86, 0.42) 78%, rgba(4, 34, 46, 0.78) 100%)',
          }}
        />
      )}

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
          IN-GAME WSL BROADCAST & TELEMETRY HUD
          ===================================================================== */}
      {hud && hud.started && (
        <>
          {/* Top Bar */}
          <div className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-start justify-between p-3.5 sm:p-5">
            {/* Top-Left: WSL Scoreboard & Wave Readout */}
            <div className="pointer-events-auto flex flex-col gap-2">
              <div className="hud-glass rounded-xl px-3.5 py-2.5 shadow-lg">
                <div className="flex items-center gap-2.5">
                  <span className="font-display text-xs font-bold uppercase tracking-[0.16em] text-cyan-300">
                    {spot.name}
                  </span>
                  <span className="h-3 w-px bg-white/20" />
                  <span className="font-mono-num text-xs font-semibold text-white/90">
                    {hud.waveHeightFt.toFixed(1)} FT
                  </span>
                  <span className="h-3 w-px bg-white/20" />
                  <span className="text-[11px] font-semibold tracking-wide text-amber-200">
                    {hud.sectionHint}
                  </span>
                </div>

                {/* Live Wave Score + Best / Heat Total */}
                <div className="mt-2 flex items-baseline gap-4">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-white/55">
                      Wave Score
                    </div>
                    <div className="font-mono-num text-2xl font-bold leading-none text-white">
                      {hud.currentWaveScore.toFixed(2)}
                    </div>
                  </div>

                  {hud.heat.active ? (
                    <>
                      <div className="h-7 w-px bg-white/15" />
                      <div>
                        <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                          <Trophy className="h-3 w-3" />
                          Heat ({formatClock(hud.heat.timeRemaining)})
                        </div>
                        <div className="font-mono-num text-lg font-bold leading-none text-white">
                          {hud.heat.topTwoTotal.toFixed(2)}{' '}
                          <span className="text-xs font-medium text-white/55">
                            / {hud.heat.targetScore.toFixed(1)}
                          </span>
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="h-7 w-px bg-white/15" />
                      <div>
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-white/55">
                          Best Wave
                        </div>
                        <div className="font-mono-num text-lg font-bold leading-none text-cyan-200">
                          {hud.bestWaveScore.toFixed(2)}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Active Barrel Tube Timer */}
              {hud.inBarrel && (
                <div className="inline-flex w-fit items-center gap-2 rounded-full border border-emerald-300/60 bg-emerald-500/25 px-3.5 py-1 backdrop-blur-md">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-300" />
                  <span className="font-display text-xs font-bold tracking-[0.16em] text-emerald-100">
                    IN THE BARREL
                  </span>
                  <span className="font-mono-num text-xs font-bold text-white">
                    {hud.barrelTime.toFixed(1)}s
                  </span>
                </div>
              )}

              {/* Maneuver Callout Feed */}
              <div className="flex flex-col gap-1.5">
                {hud.maneuvers.slice(0, 3).map((m, idx) => (
                  <div
                    key={m.id}
                    className={`inline-flex w-fit items-center gap-2 rounded-lg border px-2.5 py-1 text-xs backdrop-blur-md transition-opacity ${
                      idx === 0
                        ? m.quality === 'epic'
                          ? 'border-amber-300/65 bg-amber-500/25 text-amber-100'
                          : 'border-cyan-300/45 bg-[#09151c]/70 text-white'
                        : 'border-white/10 bg-[#09151c]/45 text-white/65 opacity-75'
                    }`}
                  >
                    <span className="font-display font-bold tracking-wider">{m.name}</span>
                    {m.detail && <span className="text-[10px] text-white/65">{m.detail}</span>}
                    <span className="font-mono-num font-bold text-cyan-300">
                      +{m.points.toFixed(1)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Top-Right: Crisp Action Buttons (inspired by air-races.vercel.app) */}
            <div className="pointer-events-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => gameRef.current?.cycleCamera()}
                title="Switch Camera (C)"
                className="hud-pill flex h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-white/90 hover:bg-white/15 cursor-pointer"
              >
                <Camera className="h-4 w-4 text-cyan-300" />
                <span className="hidden sm:inline font-display tracking-wider">
                  {CAMERA_LABELS[hud.cameraMode]}
                </span>
              </button>

              <button
                type="button"
                onClick={() => gameRef.current?.nextWave('next')}
                title="Catch Next Wave (R)"
                className="hud-pill flex h-10 w-10 items-center justify-center rounded-xl text-white/90 hover:bg-white/15 cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => gameRef.current?.toggleMute()}
                title="Toggle Audio (M)"
                className="hud-pill flex h-10 w-10 items-center justify-center rounded-xl text-white/90 hover:bg-white/15 cursor-pointer"
              >
                {hud.muted ? <VolumeX className="h-4 w-4 text-white/55" /> : <Volume2 className="h-4 w-4" />}
              </button>

              <button
                type="button"
                onClick={() => gameRef.current?.togglePause()}
                title="Pause / Menu (P)"
                className="hud-pill flex h-10 w-10 items-center justify-center rounded-xl text-white/90 hover:bg-white/15 cursor-pointer"
              >
                {hud.paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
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

          {/* Bottom Telemetry Strip (Desktop) */}
          {!isTouchDevice && (
            <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex items-end justify-between p-4 sm:p-5">
              {/* Speed & Pocket Power */}
              <div className="hud-glass flex items-center gap-4 rounded-xl px-4 py-2.5">
                <div>
                  <div className="font-mono-num text-2xl font-bold leading-none text-white">
                    {hud.speedKnots}
                  </div>
                  <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-widest text-white/55">
                    KNOTS
                  </div>
                </div>
                <div className="h-8 w-px bg-white/15" />
                <div className="w-28">
                  <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-white/65">
                    <span>Pocket</span>
                    <span className="font-mono-num text-cyan-300">
                      {Math.round(hud.pocketProximity * 100)}%
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-emerald-300 transition-all duration-100"
                      style={{ width: `${Math.round(hud.pocketProximity * 100)}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Compact Key Legend */}
              <div className="hud-pill hidden md:flex items-center gap-4 rounded-full px-4 py-2 text-[11px] text-white/75">
                <span>
                  <strong className="text-white">A/D</strong> Carve
                </span>
                <span>
                  <strong className="text-white">W/S</strong> Drive / Stall
                </span>
                <span>
                  <strong className="text-white">Space</strong> Pump / Air
                </span>
                <span>
                  <strong className="text-white">C</strong> Cam
                </span>
                <span>
                  <strong className="text-white">R</strong> Next Wave
                </span>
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
