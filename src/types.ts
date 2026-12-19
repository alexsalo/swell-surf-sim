export type SpotId = 'uluwatu' | 'teahupoo' | 'jaws';
export interface HudSnapshot {
  skip: boolean;
  started: boolean;
  paused: boolean;
  spotId: SpotId;
  muted: boolean;
  phase: string;
  approach: number;
  paddles: number;
  speedKnots: number;
  waveHeightFt: number;
  sectionHint: string;
  bpm: number;
  downLine: number;
  face: number;
  lean: number;
}
