import type { GameModeId, HeatState, ManeuverEvent } from '../types';

const HEAT_DURATION_SEC = 180; // 3-minute WSL Championship Tour heat
const HEAT_TARGET_SCORE = 15.0; // Top-2 waves combined out of 20.00

/**
 * WSL Championship Tour 0.00–10.00 wave judging engine + 2-wave Heat scoreboard.
 * Rewards variety of maneuvers, critical pocket turns, clean barrel exits, and smooth flow.
 */
export class ScoringSystem {
  public currentWaveRaw = 0;
  public currentWaveScore = 0; // Mapped cleanly onto 0.00..10.00 WSL scale
  public bestWaveScore = 0;
  public waveCount = 0;
  public maneuvers: ManeuverEvent[] = [];
  public lastWaveSummary: {
    score: number;
    maneuverCount: number;
    longestBarrel: number;
    topSpeedKt: number;
    verdict: string;
  } | null = null;

  public heat: HeatState = {
    active: false,
    timeRemaining: HEAT_DURATION_SEC,
    heatDuration: HEAT_DURATION_SEC,
    targetScore: HEAT_TARGET_SCORE,
    waveScores: [],
    topTwoTotal: 0,
    finished: false,
    won: false,
  };

  private nextEventId = 1;
  private uniqueTypesThisWave = new Set<string>();
  private maneuverCountThisWave = 0;

  public startSession(mode: GameModeId): void {
    this.bestWaveScore = 0;
    this.waveCount = 0;
    this.lastWaveSummary = null;
    this.resetWave();

    this.heat = {
      active: mode === 'heat',
      timeRemaining: HEAT_DURATION_SEC,
      heatDuration: HEAT_DURATION_SEC,
      targetScore: HEAT_TARGET_SCORE,
      waveScores: [],
      topTwoTotal: 0,
      finished: false,
      won: false,
    };
  }

  public resetWave(): void {
    this.currentWaveRaw = 0;
    this.currentWaveScore = 0;
    this.uniqueTypesThisWave.clear();
    this.maneuverCountThisWave = 0;
    this.maneuvers = [];
  }

  public addFlowPoints(amount: number): void {
    this.currentWaveRaw += amount;
    this.recomputeWslScore();
  }

  public recordManeuver(
    name: string,
    rawPoints: number,
    quality: 'good' | 'great' | 'epic',
    detail?: string
  ): ManeuverEvent {
    // WSL Variety Bonus: mixing distinct maneuvers boosts score!
    const isNewVariety = !this.uniqueTypesThisWave.has(name);
    this.uniqueTypesThisWave.add(name);
    const varietyMult = isNewVariety ? 1.18 : 0.92;

    const awarded = Number((rawPoints * varietyMult).toFixed(2));
    this.currentWaveRaw += awarded;
    this.maneuverCountThisWave += 1;
    this.recomputeWslScore();

    const ev: ManeuverEvent = {
      id: this.nextEventId++,
      name,
      points: awarded,
      quality,
      detail,
      timestamp: performance.now(),
    };
    this.maneuvers = [ev, ...this.maneuvers].slice(0, 4);
    return ev;
  }

  private recomputeWslScore(): void {
    // Smooth asymptotic WSL 0.00..10.00 curve (8+ = Excellent, 9.5+ = Legendary!)
    const score = 10 * (1 - Math.exp(-this.currentWaveRaw / 7.2));
    this.currentWaveScore = Math.min(10, Math.round(score * 100) / 100);
  }

  public completeWave(params: {
    reason: 'wipeout' | 'kickout' | 'next';
    longestBarrel: number;
    topSpeedKt: number;
  }): void {
    // Wipeout applies a realistic 25% incomplete-ride penalty unless you already exited clean
    const finalScore =
      params.reason === 'wipeout'
        ? Math.round(this.currentWaveScore * 0.72 * 100) / 100
        : this.currentWaveScore;

    if (finalScore >= 0.4 || this.maneuverCountThisWave > 0) {
      this.waveCount += 1;
      if (finalScore > this.bestWaveScore) {
        this.bestWaveScore = finalScore;
      }

      if (this.heat.active && !this.heat.finished) {
        this.heat.waveScores = [...this.heat.waveScores, finalScore].sort((a, b) => b - a);
        const top1 = this.heat.waveScores[0] ?? 0;
        const top2 = this.heat.waveScores[1] ?? 0;
        this.heat.topTwoTotal = Math.round((top1 + top2) * 100) / 100;
        if (this.heat.topTwoTotal >= this.heat.targetScore) {
          this.heat.won = true;
        }
      }

      let verdict = 'Solid Ride';
      if (finalScore >= 9.0) verdict = 'PERFECT 10 CONTENDER!';
      else if (finalScore >= 8.0) verdict = 'EXCELLENT RANGE';
      else if (finalScore >= 6.5) verdict = 'GOOD SCORE';
      else if (params.reason === 'wipeout') verdict = 'CAUGHT INSIDE';

      this.lastWaveSummary = {
        score: finalScore,
        maneuverCount: this.maneuverCountThisWave,
        longestBarrel: params.longestBarrel,
        topSpeedKt: Math.round(params.topSpeedKt),
        verdict,
      };
    }

    this.resetWave();
  }

  public updateHeatTimer(dt: number): void {
    if (!this.heat.active || this.heat.finished) return;
    this.heat.timeRemaining = Math.max(0, this.heat.timeRemaining - dt);
    if (this.heat.timeRemaining <= 0) {
      this.heat.finished = true;
      this.heat.won = this.heat.topTwoTotal >= this.heat.targetScore;
    }
  }
}
