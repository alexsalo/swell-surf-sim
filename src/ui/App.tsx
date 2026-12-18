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
  Heart,
  Link2,
  Check,
} from 'lucide-react';
import { SPOTS } from '../config/spots';
import { SurfGame } from '../engine/SurfGame';
import type { HudSnapshot, SpotId } from '../types';
import { TouchControls } from './TouchControls';
function parseInitialParams() {
  const q = new URLSearchParams(location.search);
  const spot: SpotId = q.get('spot') === 'teahupoo' ? 'teahupoo' : 'uluwatu';
  return { spot, autostart: q.get('autostart') === '1' };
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
    ? 'Stick ← drop · → climb · ↑ drive · ↓ stall · Hold Air at the lip'
    : 'A / D   Drop / climb     W / S   Drive / stall     Space   Paddle / pump / air     P   Trick guide';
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
                {bali ? 'Long carving walls' : 'Steep reef walls'}
              </p>
              <footer>
                <div className="brief">
                  <label>Big wave sets</label>Time three paddle strokes to catch
                  the wave.
                </div>
                <button className="go" onClick={() => game?.startSession()}>
                  Paddle out <ArrowUpRight />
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
                    cy={65 - Math.max(0, hud.face) * 42}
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
              {hud.phase === 'paddle' && (
                <button
                  className={'catch ' + (hud.approach < 1.85 ? 'ready' : '')}
                  onPointerDown={() => {
                    game?.triggerTouchPump(true);
                    game?.triggerTouchPump(false);
                  }}
                >
                  {hud.approach >= 1.85
                    ? 'Watch the set'
                    : hud.paddles >= 3
                      ? 'Wave caught'
                      : (isTouchDevice ? 'Tap' : 'Tap Space') +
                        ' · Paddle ' +
                        hud.paddles +
                        '/3'}
                  <span>
                    <i
                      style={{ width: 100 * (1 - hud.approach / 5.3) + '%' }}
                    />
                  </span>
                </button>
              )}
              {['miss', 'wipeout'].includes(hud.phase) && (
                <div className="result">
                  {hud.phase === 'miss' ? 'Missed wave' : 'Wipeout'}
                </div>
              )}
              <aside>
                {hud.phase === 'paddle' ? 'Incoming' : hud.sectionHint} ·{' '}
                {hud.waveHeightFt.toFixed(0)} ft
              </aside>
              {isTouchDevice && hud.phase === 'ride' && !hud.paused && (
                <TouchControls
                  onStickChange={(a, b) => game?.setTouchInput(a, b)}
                  onPumpChange={(a) => game?.triggerTouchPump(a)}
                />
              )}
              {hud.paused && (
                <div className="rest">
                  <h2>Paused</h2>
                  <small>{controls}</small>
                  <div className="guide">
                    <b>Bottom turn</b> Climb from the trough
                    <br />
                    <b>Snap</b> Climb to the lip without drive
                    <br />
                    <b>Cutback</b> Stall + climb mid-face on the shoulder
                    <br />
                    <b>Floater</b> Drive + climb over the crest
                    <br />
                    <b>Air</b> Hold {isTouchDevice ? 'Air' : 'Space'} at the lip
                    <br />
                    <b>360</b> Keep steering through an air
                  </div>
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
