import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  Waves,
  Camera,
  Heart,
  Link2,
  Check,
} from 'lucide-react';
import { SPOTS, WAVE_SIZE_LIST } from '../config/spots';
import { SurfGame } from '../engine/SurfGame';
import type {
  CameraModeId,
  GameModeId,
  HudSnapshot,
  SpotId,
  WaveSizeId,
} from '../types';
import { TouchControls } from './TouchControls';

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

  const rawCam = params.get('cam') as CameraModeId | null;

  return {
    spot: rawSpot === 'teahupoo' ? rawSpot : 'uluwatu',
    size:
      rawSize && ['fun', 'overhead', 'heavy'].includes(rawSize)
        ? rawSize
        : 'overhead',
    mode: 'freesurf',
    cam: rawCam === 'pov' ? rawCam : 'drone',
    autostart: params.get('autostart') === '1',
  };
}

export const App: React.FC = () => {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const gameRef = useRef<SurfGame | null>(null);
  const initial = useMemo(() => parseInitialParams(), []);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [isTouchDevice, setIsTouchDevice] = useState(false);

  useEffect(() => {
    const coarse =
      window.matchMedia('(pointer: coarse)').matches ||
      'ontouchstart' in window;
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
      game.startSession();
    }

    return () => {
      game.dispose();
      gameRef.current = null;
    };
  }, [initial]);

  const spot = hud ? SPOTS[hud.spotId] : SPOTS[initial.spot];

  const [copied, setCopied] = useState(false);
  const game = gameRef.current;
  const bali = spot.id === 'uluwatu';
  const change = () => game?.setSpot(bali ? 'teahupoo' : 'uluwatu');
  const share = async () => {
    const url = new URL(location.href);
    url.searchParams.set('autostart', '1');
    try {
      await navigator.clipboard.writeText(url.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt('Copy session link', url.href);
    }
  };
  const controls = isTouchDevice
    ? 'Stick ↑ accelerate · ↓ stall · ← drop · → climb · Hold pump for air'
    : 'A / D   Drop / climb      W / S   Accelerate / stall      Space   Pump · Hold for air      C   Camera';
  return (
    <main>
      <div className="absolute inset-0" ref={canvasHostRef} />
      {hud && (
        <section className={hud.started ? 'session' : 'setup'}>
          <header>
            <strong>
              <Waves size={28} /> SWELL
            </strong>
            {hud.started && <span className="place">{spot.name}</span>}
            <nav>
              {hud.started && (
                <>
                  <button
                    title="Switch camera (C)"
                    onClick={() => game?.cycleCamera()}
                  >
                    <Camera />
                    {hud.cameraMode}
                  </button>
                  <button
                    title="Next wave (R)"
                    onClick={() => game?.nextWave()}
                  >
                    <RotateCcw />
                  </button>
                </>
              )}
              <button title="Copy session link" onClick={share}>
                {copied ? <Check /> : <Link2 />}
              </button>
              <button title="Sound (M)" onClick={() => game?.toggleMute()}>
                {hud.muted ? <VolumeX /> : <Volume2 />}
              </button>
              {hud.started && (
                <button title="Pause (P)" onClick={() => game?.togglePause()}>
                  <Pause />
                </button>
              )}
            </nav>
          </header>
          {!hud.started ? (
            <article>
              <div className="eyebrow">
                <i /> Free surf &nbsp; / &nbsp; {bali ? '01' : '02'} — 02
              </div>
              <div className="title">
                <h1>{spot.name}</h1>
                <button title="Previous break" onClick={change}>
                  <ChevronLeft />
                </button>
                <button title="Next break" onClick={change}>
                  <ChevronRight />
                </button>
              </div>
              <p>
                {spot.location} &nbsp; · &nbsp;{' '}
                {bali ? 'Long carving walls' : 'Hollow reef breaks'}
              </p>
              <footer>
                <div>
                  <label>Wave size</label>
                  <div className="options">
                    {WAVE_SIZE_LIST.map((w) => (
                      <button
                        key={w.id}
                        aria-pressed={hud.waveSize === w.id}
                        onClick={() => game?.setWaveSize(w.id)}
                      >
                        {w.rangeFt}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label>Camera</label>
                  <div className="options">
                    {(['drone', 'pov'] as const).map((cam) => (
                      <button
                        key={cam}
                        aria-pressed={hud.cameraMode === cam}
                        onClick={() => game?.setCameraMode(cam)}
                      >
                        {cam}
                      </button>
                    ))}
                  </div>
                </div>
                <button className="go" onClick={() => game?.startSession()}>
                  Drop in <ArrowUpRight />
                </button>
              </footer>
              <small>{controls}</small>
            </article>
          ) : (
            <>
              <div
                className="watch"
                title="Pocket position · Speed · Simulated heart rate"
              >
                <svg width="86" height="86" viewBox="0 0 100 100">
                  <circle
                    cx="50"
                    cy="50"
                    r="48"
                    fill="#001e27aa"
                    stroke="#ffffff80"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r="44"
                    stroke="white"
                    strokeWidth="3"
                    strokeDasharray="1 6.68"
                    fill="none"
                  />
                  <path
                    d="M14 43 Q28 25 84 38 M16 65 Q28 47 86 60"
                    fill="none"
                    stroke="#ffffff88"
                  />
                  <circle
                    cx="40"
                    cy="46"
                    r="13"
                    fill="#d6ff633a"
                    stroke="#d6ff63"
                  />
                  <circle
                    cx={Math.min(84, Math.max(16, 30 + hud.downLine * 1.55))}
                    cy={65 - hud.face * 42}
                    r="4"
                    fill="white"
                  />
                </svg>
                <div>
                  <b>{Math.round(hud.speedKnots * 1.852)}</b> km/h
                  <br />
                  <Heart size={13} fill="#ff806e" /> {hud.bpm} bpm
                </div>
              </div>
              {hud.phase === 'wipeout' ? (
                <div className="wash">
                  Wipeout<small>Next wave</small>
                </div>
              ) : (
                hud.warning && (
                  <div className="pinch">
                    Closing ahead · {isTouchDevice ? '↑' : 'W / ↑'} accelerate
                  </div>
                )
              )}
              <aside>
                {hud.phase === 'wipeout'
                  ? 'Wipeout'
                  : hud.inBarrel
                    ? 'Tube · ' + hud.barrelTime.toFixed(1) + ' s'
                    : hud.sectionHint}{' '}
                · {hud.waveHeightFt.toFixed(1)} ft
              </aside>
              {isTouchDevice && !hud.paused && (
                <TouchControls
                  onStickChange={(a, b) => game?.setTouchInput(a, b)}
                  onPumpChange={(a) => game?.triggerTouchPump(a)}
                />
              )}
              {hud.paused && (
                <div className="rest">
                  <h2>Paused</h2>
                  <small>{controls}</small>
                  <button className="go" onClick={() => game?.togglePause()}>
                    Resume
                  </button>
                  <button onClick={() => game?.returnToMenu()}>
                    Change break
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </main>
  );
};
