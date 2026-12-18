export type SpotId = 'uluwatu' | 'trestles' | 'teahupoo';
export type WaveSizeId = 'fun' | 'overhead' | 'heavy';
export type GameModeId = 'freesurf' | 'heat' | 'barrel';
export type CameraModeId = 'chase' | 'pov' | 'water' | 'drone';

export interface SpotConfig {
  id: SpotId;
  name: string;
  location: string;
  tagline: string;
  /** Direction wave peels: 1 = left-hander visual feel, -1 = right-hander mirrored */
  breakDirection: 1 | -1;
  /** Base wave height in meters at "overhead" size */
  baseHeight: number;
  /** How hollow the lip curls (0.35 = open carving wall, 1.25 = heavy slab barrel) */
  baseHollowness: number;
  /** How long the open shoulder stretches down the line (meters) */
  shoulderLength: number;
  /** Base peel speed along the reef (m/s) */
  peelSpeed: number;
  /** How much reef sections pulse between carving walls & hollow tubes */
  sectionDrama: number;
  /** Palette & lighting */
  palette: {
    deepWater: string;
    midWater: string;
    shallowGlow: string;
    lipSubsurface: string;
    foamColor: string;
    skyZenith: string;
    skyHorizon: string;
    sunColor: string;
    fogColor: string;
    sunElevationDeg: number;
    sunAzimuthDeg: number;
    exposure: number;
  };
  environment: 'uluwatu' | 'trestles' | 'teahupoo';
}

export interface WaveSizeConfig {
  id: WaveSizeId;
  label: string;
  rangeFt: string;
  heightMult: number;
  speedMult: number;
  curlMult: number;
}

export interface InputState {
  steer: number; // -1 (left/bottom) .. +1 (right/top)
  trim: number; // -1 (stall/brake) .. +1 (accelerate/lean forward)
  pumpPressed: boolean;
  pumpJustPressed: boolean;
  grabPressed: boolean;
}

export interface ManeuverEvent {
  id: number;
  name: string;
  points: number;
  quality: 'good' | 'great' | 'epic';
  detail?: string;
  timestamp: number;
}

export type SurferPhase = 'dropin' | 'riding' | 'airborne' | 'wipeout' | 'kickout';

export interface HeatState {
  active: boolean;
  timeRemaining: number;
  heatDuration: number;
  targetScore: number;
  waveScores: number[];
  topTwoTotal: number;
  finished: boolean;
  won: boolean;
}

export interface HudSnapshot {
  started: boolean;
  paused: boolean;
  spotId: SpotId;
  waveSize: WaveSizeId;
  gameMode: GameModeId;
  cameraMode: CameraModeId;
  muted: boolean;
  phase: SurferPhase;
  speedKnots: number;
  waveHeightFt: number;
  sectionHint: string;
  inBarrel: boolean;
  barrelTime: number;
  barrelIntensity: number; // 0..1 for POV water droplets & vignette
  pocketProximity: number; // 0..1
  pumpMomentum: number; // 0..1
  bpm: number; // Live surfer heart rate / adrenaline (88..178)
  radarX: number; // Normalized surfer down-the-line x (-1..+1)
  radarU: number; // Normalized surfer face position (0..1)
  radarHeading: number; // Surfer heading angle (radians)
  currentWaveScore: number; // 0..10 WSL scale
  bestWaveScore: number;
  waveCount: number;
  maneuvers: ManeuverEvent[];
  heat: HeatState;
  lastWaveSummary: {
    score: number;
    maneuverCount: number;
    longestBarrel: number;
    topSpeedKt: number;
    verdict: string;
  } | null;
}
