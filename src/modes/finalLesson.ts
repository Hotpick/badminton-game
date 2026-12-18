import type { PlayerId } from '../sim/rules';
import { SCORING } from '../sim/rules';
import { SIM_DT } from '../sim/constants';
import type { Settings } from '../ui/settings';
import { toast } from '../ui/toast';
import { markLesson, saveProgress } from '../ui/tutorialProgress';
import { type Device, LessonRun, lessonAssists, withButtons } from './lessons';
import { MatchMode } from './match';
import type { Mode, TouchAction } from './mode';
import type { TutorialOptions } from './tutorial';

/** Пауза після розіграшу, коли рахунок уроку починається знову, — як між очками в матчі (с). */
const RESTART_AFTER = 1.8;

/**
 * Урок 11 (S008): справжні розіграші проти найслабшого AI за звичайними правилами.
 * Матч той самий, що в грі (S008-I1); урок лише веде свій рахунок «3 раніше за 5».
 */
export class FinalLesson implements Mode {
  readonly title: string;
  readonly run: LessonRun;
  readonly pauseActionsEverywhere = true;
  readonly matchMode: MatchMode;
  private readonly hud: HTMLDivElement;
  private device: Device;
  private slow = false;
  /** Скільки ще чекати до нового рахунку з 0:0; null — не треба. */
  private restartIn: number | null = null;
  private skipShown = false;
  private onChange: () => void = () => {};
  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (e.code !== 'Escape' && e.code !== 'KeyM' && this.device === 'pad') {
      this.device = 'kb';
      this.renderHud();
    }
  };

  constructor(private readonly opts: TutorialOptions & { settings: Settings; p1Pad: number | null }) {
    const { lesson, practice, touch, settings } = opts;
    this.title = practice ? `Практика · ${lesson.name}` : `Урок ${lesson.id} · ${lesson.name}`;
    this.run = new LessonRun(lesson, practice);
    // Асисти уроку — у копію налаштувань для цього матчу; збережені не змінюються (S008-I2).
    const a = lessonAssists(lesson, !!touch);
    const players: Settings['players'] = [{ ...settings.players[0], ...a }, settings.players[1]];
    this.matchMode = new MatchMode({
      system: SCORING['3x15'],
      opponent: { kind: 'ai', level: this.run.step.rally!.level },
      p1Pad: opts.p1Pad,
      settings: { ...settings, players },
      onRally: (w) => this.onRally(w),
    });
    this.device = touch ? 'touch' : navigator.getGamepads?.().some((p) => p) ? 'pad' : 'kb';
    this.hud = document.createElement('div');
    this.hud.id = 'lesson';
    document.getElementById('stage')!.appendChild(this.hud);
    document.body.classList.add('rally-lesson');
    window.addEventListener('keydown', this.onKeyDown);
    this.renderHud();
  }

  get layer() {
    return this.matchMode.layer;
  }

  setOnChange(fn: () => void): void {
    this.onChange = fn;
    this.matchMode.setOnChange(fn);
  }

  onTimeScale(scale: number): void {
    this.slow = scale < 1;
    this.renderHud();
  }

  private onRally(winner: PlayerId): void {
    const res = this.run.record(winner === 0, { slow: this.slow });
    if (res === 'reset') {
      toast([{ text: 'AI виграв 5', cls: 'bad' }, { text: 'Ще раз — з 0:0' }], 1600);
      this.restartIn = RESTART_AFTER;
    } else if (res === 'lesson-done') {
      markLesson(this.opts.progress, this.run.lesson.id, 'passed', this.run.finished);
      saveProgress(this.opts.progress);
      this.opts.onFinish(this.run.lesson);
    }
    this.renderHud();
  }

  step(): void {
    this.matchMode.step();
    this.run.tick(SIM_DT);
    if (this.restartIn !== null && (this.restartIn -= SIM_DT) <= 0) {
      this.restartIn = null;
      this.matchMode.restart();
    }
    if (this.run.canSkip !== this.skipShown) {
      this.skipShown = this.run.canSkip;
      this.renderHud();
      this.onChange();
    }
  }

  render(alpha: number): void {
    this.matchMode.render(alpha);
  }

  private counter(): string {
    const r = this.run;
    if (this.slow) return '<span class="warn">Повільний режим (T): розіграші не зараховуються</span>';
    if (r.practice) {
      const pct = r.attempts ? `${Math.round((r.successes / r.attempts) * 100)}%` : '—';
      return `Розіграші: виграно ${r.successes} з ${r.attempts} (${pct}) · серія ${r.streak}, рекорд ${r.bestStreak}`;
    }
    return `Ти <b>${r.have}</b> : <b>${r.lost}</b> AI <span class="sub">· до ${r.step.need} перемог, AI — до ${r.step.rally!.lose}</span>`;
  }

  private renderHud(): void {
    const r = this.run;
    const skip = r.canSkip ? `<div class="sub">Не виходить? ${this.device === 'kb' ? '<kbd>Esc</kbd>' : 'Пауза'} → «Пропустити урок»</div>` : '';
    this.hud.innerHTML = `
      <div class="t">${this.title}</div>
      <div class="h">${r.done ? 'Урок пройдено.' : withButtons(r.step.hint, this.device, (b) => `<kbd>${b}</kbd>`)}</div>
      <div class="c">${r.done ? '' : this.counter()}</div>${skip}`;
  }

  private skip(): void {
    markLesson(this.opts.progress, this.run.lesson.id, 'skipped');
    saveProgress(this.opts.progress);
    this.opts.onFinish(this.run.lesson);
  }

  onKey(e: KeyboardEvent): boolean {
    if (e.code === 'KeyR') {
      this.restartLesson();
      return true;
    }
    return this.matchMode.onKey(e);
  }

  private restartLesson(): void {
    this.run.restartStep();
    this.restartIn = null;
    this.matchMode.restart();
    this.renderHud();
  }

  touchActions(): TouchAction[] {
    return [
      { label: 'Почати заново (0:0)', run: () => this.restartLesson(), resume: true },
      ...(this.run.canSkip ? [{ label: 'Пропустити урок', run: () => this.skip(), resume: true }] : []),
      ...this.matchMode.touchActions(),
      { label: 'До списку уроків', run: () => this.opts.onExitToList(), resume: true },
    ];
  }

  panelHtml(): string {
    const r = this.run;
    return `
      <p>${r.lesson.summary}</p>
      <p>Звичайні правила: подача, рахунок, зміна подачі — як у матчі. Урок рахує лише виграні й програні розіграші.</p>
      <h2>Керування</h2>
      <ul class="keys">
        <li><kbd>R</kbd> почати заново з 0:0</li>
        <li><kbd>Esc</kbd> пауза: там же — до списку уроків</li>
      </ul>
      ${this.matchMode.panelHtml()}`;
  }

  onViewportChange(): void {
    this.matchMode.onViewportChange();
  }

  cameraPoints() {
    return this.matchMode.cameraPoints();
  }

  usesTouch(): boolean {
    return this.matchMode.usesTouch();
  }

  usesPad(index: number): boolean {
    return this.matchMode.usesPad(index);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    document.body.classList.remove('rally-lesson');
    this.hud.remove();
    this.matchMode.dispose();
  }
}
