import { bindings, type Quality } from '../config/input';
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
import { SPOTS, order } from '../config/spots';
import { SurfGame } from '../engine/SurfGame';
import type { HudSnapshot } from '../types';
import { TouchControls } from './TouchControls';
function parseInitialParams() {
  const q = new URLSearchParams(location.search);
  const spot = order.find((id) => id === q.get('spot')) ?? 'uluwatu';
  let skip = q.get('skip');
  if (skip === null)
    try {
      skip = localStorage.getItem('swell-skip');
    } catch {}
  return { spot, skip: skip === '1', autostart: q.get('autostart') === '1' };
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

  const [quality, setQuality] = useState<Quality>(() => {
    try {
      const q = localStorage.getItem('swell-resolution-choice');
      if (q === 'native' || q === 'ultra' || q === 'balanced') return q;
    } catch {}
    return 'ultra';
  });
  useEffect(() => {
    const g = gameRef.current;
    if (!g) return;
    if (g.quality !== quality) {
      g.quality = quality;
      g.resize();
    }
    try {
      localStorage.setItem('swell-resolution-choice', quality);
    } catch {}
  }, [quality]);
  const { climb, drop, drive, stall } = bindings;
  const k = isTouchDevice ? 2 : 0;
  const settings = (
    <div className="preferences">
      <label>
        Resolution
        <select
          value={quality}
          onChange={(e) => setQuality(e.target.value as Quality)}
        >
          <option value="balanced">Balanced</option>
          <option value="native">Native</option>
          <option value="ultra">Ultra</option>
        </select>
      </label>
    </div>
  );
  const spot = hud ? SPOTS[hud.spotId] : SPOTS[initial.spot];

  const [copied, setCopied] = useState(false);
  const game = gameRef.current;
  const index = order.indexOf(spot.id);
  const change = (n: number) =>
    game?.setSpot(order[(index + n + order.length) % order.length]);
  const skipSwitch = (
    <button
      type="button"
      className="skip"
      role="switch"
      aria-checked={!!hud?.skip}
      onClick={() => game?.toggleSkip()}
    >
      <span />
      Skip paddling
    </button>
  );
  const share = async () => {
    const url = new URL(location.href);
    url.searchParams.set('autostart', '1');
    url.searchParams.set('spot', spot.id);
    url.searchParams.set('skip', hud?.skip ? '1' : '0');
    try {
      await navigator.clipboard.writeText(url.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt('Copy session link', url.href);
    }
  };
  const controls = `${climb[k]} / ${drop[k]}   Lean up / down     ${drive[k]} / ${stall[k]}   Drive / stall     ${isTouchDevice ? 'Hold Air at the lip' : 'Space   Paddle / pump / air     P   Trick guide'}`;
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
                <i /> Free surf &nbsp; / &nbsp; 0{index + 1} — 03
              </div>
              <div className="title">
                <h1>{spot.name}</h1>
                <button title="Previous break" onClick={() => change(-1)}>
                  <ChevronLeft />
                </button>
                <button title="Next break" onClick={() => change(1)}>
                  <ChevronRight />
                </button>
              </div>
              <p>
                {spot.location} &nbsp; · &nbsp; {spot.description}
              </p>
              <footer>
                <div className="brief">
                  {skipSwitch}
                  <small>
                    {hud.skip
                      ? 'Start on the face every wave.'
                      : 'Tap ' +
                        (isTouchDevice ? 'Paddle' : 'Space') +
                        ' three times when the cue turns green.'}
                  </small>
                </div>
                <button className="go" onClick={() => game?.startSession()}>
                  {hud.skip ? 'Surf now' : 'Paddle out'} <ArrowUpRight />
                </button>
              </footer>
              {settings}
              <small>{controls}</small>
            </article>
          ) : (
            <>
              <div
                className="watch"
                title="Pocket position · Lean · Speed · Simulated heart rate"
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
                  {hud.phase === 'ride' && (
                    <g aria-label="Lean">
                      <path
                        d="M79 21 A41 41 0 0 1 79 79"
                        stroke="#ffffff50"
                        strokeWidth="3"
                        fill="none"
                      />
                      <circle
                        cx="91"
                        cy="50"
                        r="4"
                        transform={`rotate(${-45 * hud.lean} 50 50)`}
                        fill="#d6ff63"
                        stroke="#183743"
                      />
                    </g>
                  )}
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
                  <h2>Trick guide</h2>
                  <div className="guide">
                    {[
                      [
                        'Paddle',
                        'Space ×3',
                        'Tap Paddle ×3',
                        'Wait for the green cue.',
                      ],
                      [
                        'Pump',
                        'Space',
                        'Tap Pump',
                        'Tap below mid-face to build speed.',
                      ],
                      [
                        'Bottom turn',
                        drop[0] + ' → ' + climb[0],
                        drop[2] + ' then ' + climb[2],
                        'Lean down, then load the opposite rail in the trough.',
                      ],
                      [
                        'Snap',
                        climb[0],
                        climb[2],
                        'Lean hard into the lip without drive or pump.',
                      ],
                      [
                        'Cutback',
                        stall[0] + ' + ' + climb[0],
                        '↖',
                        'Stall and lean up together mid-face on the shoulder.',
                      ],
                      [
                        'Floater',
                        drive[0] + ' + ' + climb[0],
                        '↗',
                        'Drive and climb over the crest.',
                      ],
                      [
                        'Air',
                        climb[0] + ' + Space',
                        climb[2] + ' + Air',
                        'Carry speed up the lip for more height. Release to land.',
                      ],
                      [
                        'Air 360',
                        drop[0] + ' or ' + climb[0],
                        drop[2] + ' or ' + climb[2],
                        'Hold one direction in the air. Faster airs give more time.',
                      ],
                    ].map(([name, key, touch, hint]) => (
                      <div key={name}>
                        <b>{name}</b>
                        <kbd>{isTouchDevice ? touch : key}</kbd>
                        <span>{hint}</span>
                      </div>
                    ))}
                  </div>
                  <small>
                    {drive[k]} Drive · {stall[k]} Stall · {climb[k]} / {drop[k]}{' '}
                    Lean up / down
                    {isTouchDevice
                      ? ' · Push farther for tighter turns'
                      : ' · R New wave · P Resume'}
                    {!isTouchDevice && (
                      <>
                        <br />
                        Tap for a small lean, hold to carve harder, or hold
                        Shift for a gentle turn.
                      </>
                    )}
                  </small>
                  {settings}
                  {skipSwitch}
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
