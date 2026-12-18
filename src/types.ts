export type SpotId = 'uluwatu' | 'teahupoo';
export type CameraModeId = 'pov' | 'drone';
export type WaveSizeId = 'fun' | 'overhead' | 'heavy';
export type GameModeId = 'freesurf';
export interface HudSnapshot {
  started: boolean;
  paused: boolean;
  spotId: SpotId;
  cameraMode: CameraModeId;
  waveSize: WaveSizeId;
  muted: boolean;
  phase: string;
  warning: boolean;
  speedKnots: number;
  waveHeightFt: number;
  sectionHint: string;
  inBarrel: boolean;
  barrelTime: number;
  bpm: number;
  downLine: number;
  face: number;
}
