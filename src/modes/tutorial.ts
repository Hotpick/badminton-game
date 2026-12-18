import type { Graphics } from 'pixi.js';
import { COLORS, groundCircle, groundQuad } from '../render/view';
import { toast } from '../ui/toast';
import { type TutorialProgress, markLesson, saveProgress } from '../ui/tutorialProgress';
import { AI_LEVELS, AiPlayer } from '../ai/aiPlayer';
import { SHOT_FAMILIES } from '../input/types';
import { HitDrill, type FeedResult } from './hitDrill';
import { type Device, type ErrorKind, type Lesson, LessonRun, errorOf, hasDemo, hintFor, lessonAssists, tipText, touchCues, withButtons } from './lessons';
import { touchPad } from '../input/touch';
import { readinessTier } from '../sim/shots';
import { SIM_DT } from '../sim/constants';
import { Mode, TouchAction } from './mode';

/** Позначку чи базу вважаємо досягнутою ближче за це (м). */
const REACH = { marker: 0.45, base: 0.5 };
/** Показ ШІ (S008 §2.6): скільки подач і як довго світиться натиснутий split-step (с). */
const DEMO = { feeds: 3, flash: 0.35 };
/** Клавіші, що не переривають показ: пауза, меню, сповільнення. */
const DEMO_KEEP = new Set(['Escape', 'KeyM', 'KeyP', 'KeyT']);

export interface TutorialOptions {
  lesson: Lesson;
  /** Практика: без умов, крок перемикає гравець (S008 §2.7). */
  practice: boolean;
  /** Кнопки на екрані (телефон); null — клавіатура/геймпад. */
  touch: { vibration: boolean } | null;
  progress: TutorialProgress;
  /** Урок пройдено — показати, що далі. */
  onFinish: (lesson: Lesson) => void;
  /** «До списку уроків» з паузи. */
  onExitToList: () => void;
}

/**
 * Навчання (S008): урок чи практика поверх звичайного тренування з роботом.
 * Фізика, удари й правила — ті самі, що в грі (S008-I1); урок лише задає подачі, асисти й умову кроку.
 */
export class Tutorial implements Mode {
  readonly title: string;
  readonly run: LessonRun;
  readonly pauseActionsEverywhere = true;
  private readonly drill: HitDrill;
  private readonly hud: HTMLDivElement;
  private device: Device;
  /** Повільний режим: спроби не зараховуються (S008-I3). */
  private slow = false;
  /** Урок руху: індекс позначки і куди біжимо зараз. */
  private marker = 0;
  private toBase = false;
  private onChange: () => void = () => {};
  /** Показ ШІ: скільки подач ще показати; яким крокам уже показували самі. */
  private demoLeft = 0;
  private readonly demoShown = new Set<number>();
  /** Показ іде вдвічі повільніше: кожен другий крок пропускаємо. */
  private demoTick = false;
  private demoKeys = '';
  private splitFlashUntil = 0;
  /** Звична пауза робота між подачами (крок може її скоротити). */
  private readonly baseRest: number;
  private skipShown = false;
  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (e.code !== 'Escape' && e.code !== 'KeyM') this.setDevice('kb');
    if (this.drill.autopilot && !DEMO_KEEP.has(e.code)) this.stopDemo();
  };
  private readonly onPointerDown = () => {
    if (this.drill.autopilot && this.device === 'touch') this.stopDemo();
  };

  constructor(private readonly opts: TutorialOptions) {
    const { lesson, practice, touch } = opts;
    this.title = practice ? `Практика · ${lesson.name}` : `Урок ${lesson.id} · ${lesson.name}`;
    this.run = new LessonRun(lesson, practice);
    this.drill = new HitDrill(undefined, touch);
    this.baseRest = this.drill.rest;
    this.applyAssists();
    this.drill.timingLesson = lesson.id === 2;
    this.drill.onResult = (r) => this.onResult(r);
    this.drill.extraOverlay = (g) => this.drawMarkers(g);
    this.device = touch ? 'touch' : navigator.getGamepads?.().some((p) => p) ? 'pad' : 'kb';
    this.hud = document.createElement('div');
    this.hud.id = 'lesson';
    document.getElementById('stage')!.appendChild(this.hud);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('pointerdown', this.onPointerDown);
    this.applyStep();
  }

  /** Асисти уроку — у світ тренування, не в налаштування (S008-I2). Показ ШІ їх вимикає, тож після нього — знову. */
  private applyAssists(): void {
    const a = lessonAssists(this.run.lesson, !!this.drill.usesTouch());
    this.drill.world.assist[0].autoTiming = a.autoTiming;
    this.drill.world.assist[0].autoReturn = a.autoReturn;
    this.drill.autoSplit = a.autoSplit;
  }

  // ---------- Показ ШІ ----------

  get demoing(): boolean {
    return !!this.drill.autopilot || this.drill.demo;
  }

  /** Показати крок: ШІ («Важкий») грає за гравця кілька подач, удвічі повільніше. */
  startDemo(): void {
    if (this.run.done || !hasDemo(this.run.step)) return;
    if (this.drill.timingLesson) {
      // Урок 2 має власний показ із відліком до відпуску.
      this.drill.demo = true;
    } else {
      const ai = new AiPlayer(this.drill.world, 1, AI_LEVELS.hard);
      const force = this.run.step.demo;
      ai.force = force ? { ...force } : null;
      this.drill.autopilot = ai;
      // ШІ стрибає під уявний розіграш, а робот б'є за таймером тренування — тож split-step показу
      // робить таймер, рівно під удар робота (як і має виглядати Perfect).
      this.drill.autoSplit = true;
      this.demoLeft = DEMO.feeds;
    }
    this.drill.restart();
    this.renderHud();
    this.onChange();
  }

  stopDemo(): void {
    if (!this.demoing) return;
    this.drill.autopilot = null;
    this.drill.demo = false;
    this.demoKeys = '';
    this.applyAssists();
    this.drill.restart();
    this.renderHud();
    this.onChange();
  }

  /**
   * Екранні кнопки (сенсор, S008 §2.9): кнопки кроку пульсують, а під час показу ШІ видно,
   * що він тримає і куди веде джойстик.
   */
  private guideTouch(): void {
    if (this.device !== 'touch') return;
    const i = this.drill.lastInput;
    if (this.drill.autopilot && i) {
      const acts = [...SHOT_FAMILIES.filter((f) => i.shot[f]), ...(i.explosive ? ['explosive' as const] : [])];
      touchPad().guide([], false, { acts, move: i.move });
      return;
    }
    const cues = this.run.done ? { acts: [], stick: false } : touchCues(this.run.step);
    touchPad().guide(cues.acts, cues.stick, null);
  }

  /** Які кнопки зараз «натискає» ШІ — підсвічуємо в підказці. */
  private updateDemoKeys(): void {
    const i = this.drill.lastInput;
    if (!this.drill.autopilot || !i) return;
    this.guideTouch();
    if (i.splitPressed) this.splitFlashUntil = this.drill.world.time + DEMO.flash;
    const keys = [
      Math.hypot(i.move.x, i.move.y) > 0.15 ? '[move]' : '',
      ...SHOT_FAMILIES.filter((f) => i.shot[f] || i.shotPressed === f).map((f) => `[${f}]`),
      this.drill.world.time < this.splitFlashUntil || this.drill.world.players[0].mode === 'split' ? '[split]' : '',
      i.explosive || i.explosivePressed ? '[jump]' : '',
    ].filter(Boolean).join(' ');
    if (keys === this.demoKeys) return;
    this.demoKeys = keys;
    this.renderHud();
  }

  get layer() {
    return this.drill.layer;
  }

  setOnChange(fn: () => void): void {
    this.onChange = fn;
  }

  onTimeScale(scale: number): void {
    this.slow = scale < 1;
    this.renderHud();
  }

  private setDevice(d: Device): void {
    if (d === this.device || this.device === 'touch') return;
    this.device = d;
    this.renderHud();
    this.onChange();
  }

  /** Новий крок (чи той самий заново): подачі, позначки, чистий корт. */
  private applyStep(): void {
    this.drill.demo = false;
    if (this.drill.autopilot) {
      this.drill.autopilot = null;
      this.applyAssists();
    }
    this.drill.feeds = this.run.done ? null : this.run.step.feeds;
    this.drill.rest = (!this.run.done && this.run.step.rest) || this.baseRest;
    this.marker = 0;
    this.toBase = false;
    this.drill.restart();
    this.renderHud();
    this.onChange();
    // Уроки 6–8: перед першою спробою кожного кроку показ іде сам (лише в уроці, не в практиці).
    const r = this.run;
    if (!r.practice && !r.done && r.lesson.autoDemo && !this.demoShown.has(r.stepIndex) && hasDemo(r.step)) {
      this.demoShown.add(r.stepIndex);
      this.startDemo();
    }
  }

  step(): void {
    if (this.drill.autopilot) {
      this.demoTick = !this.demoTick;
      if (this.demoTick) return;
    }
    this.drill.step();
    this.updateDemoKeys();
    if (!this.demoing) this.run.tick(SIM_DT);
    if (this.run.canSkip !== this.skipShown) {
      this.skipShown = this.run.canSkip;
      this.renderHud();
      this.onChange();
    }
    const cue = this.hud.querySelector('.cue');
    if (cue) {
      const left = this.drill.timeLeft;
      const swing = this.drill.world.players[0].swing;
      const spot = this.drill.approachSpot;
      const pos = this.drill.world.players[0].pos;
      const moving = spot && Math.hypot(pos.x - spot.x, pos.y - spot.y) > 0.2;
      const action = moving ? 'Біжи до кільця' : left === null ? (spot ? 'Зупинись' : 'На базу') : left > 1 ? 'Приготуйся' :
        left <= 0.035 ? 'Відпусти!' : !swing ? 'Затисни' : 'Тримай';
      const msg = left === null && swing?.contacted ? 'Удар' :
        action + (left === null ? '' : ' · ' + Math.max(0, left).toFixed(2) + ' с');
      const label = swing ? msg + ' · сила ' + Math.round(swing.power * 100) + '%' : msg;
      if (cue.textContent !== label) cue.textContent = label;
    }
    if (this.device !== 'touch' && navigator.getGamepads?.().some((p) => p && (p.buttons.some((b) => b.pressed) || p.axes.some((x) => Math.abs(x) > 0.5)))) {
      this.setDevice('pad');
      // Будь-яка кнопка геймпада, крім Start/Select, перериває показ.
      const pads = navigator.getGamepads?.() ?? [];
      if (this.drill.autopilot && pads.some((p) => p && p.buttons.some((b, k) => b.pressed && k !== 8 && k !== 9))) this.stopDemo();
    }
    this.stepMarkers();
  }

  /** Урок руху: позначка → база → наступна позначка. */
  private stepMarkers(): void {
    const markers = this.run.done ? undefined : this.run.step.markers;
    if (!markers) return;
    const me = this.drill.world.players[0];
    const target = this.toBase ? me.base : markers[this.marker];
    if (Math.hypot(me.pos.x - target.x, me.pos.y - target.y) > (this.toBase ? REACH.base : REACH.marker)) return;
    if (!this.toBase) {
      this.toBase = true;
      this.renderHud();
      return;
    }
    this.toBase = false;
    this.marker = (this.marker + 1) % markers.length;
    this.count(true);
  }

  private onResult(r: FeedResult): void {
    const c = r.contact;
    if (this.drill.autopilot) {
      // Спроба показу не зараховується (S008-I3).
      this.run.record(true, { slow: true });
      if (--this.demoLeft <= 0) this.stopDemo();
      else this.renderHud();
      return;
    }
    if (this.drill.demo) {
      this.drill.demo = false;
      this.renderHud();
      return;
    }
    const attempt = {
      outcome: r.outcome,
      timing: c && c.timing !== 'none' ? c.timing : null,
      power: c?.power ?? null,
      split: r.split,
      family: c?.family ?? null,
      landing: r.landing,
      shot: c?.shot ?? null,
      lunged: r.lunged,
      deceived: r.deceived,
      ready: !!c && readinessTier(c.readiness) === 'ready',
    };
    const ok = this.run.judge(attempt);
    this.count(ok, r.outcome === 'in', errorOf(attempt));
  }

  private count(ok: boolean, inCourt?: boolean, error?: ErrorKind | null): void {
    const res = this.run.record(ok, { slow: this.slow, inCourt, error });
    if (res === 'step-done') {
      toast([{ text: 'Крок пройдено', cls: 'ok' }, { text: `Далі: крок ${this.run.stepIndex + 1} з ${this.run.lesson.steps.length}` }], 1600);
      this.applyStep();
      return;
    }
    if (res === 'lesson-done') {
      markLesson(this.opts.progress, this.run.lesson.id, 'passed', this.run.finished);
      saveProgress(this.opts.progress);
      this.applyStep();
      this.opts.onFinish(this.run.lesson);
      return;
    }
    this.renderHud();
    this.onChange();
  }

  /** «Пропустити»: урок позначено пропущеним, курс іде далі (S008 §2.4). */
  private skip(): void {
    markLesson(this.opts.progress, this.run.lesson.id, 'skipped');
    saveProgress(this.opts.progress);
    this.opts.onFinish(this.run.lesson);
  }

  private restartStep(): void {
    this.run.restartStep();
    this.applyStep();
  }

  private nextStep(): void {
    this.run.goTo(this.run.stepIndex + 1);
    this.applyStep();
  }

  render(alpha: number): void {
    this.drill.render(alpha);
  }

  private drawMarkers(g: Graphics): void {
    if (this.drill.timingLesson && !this.run.done) {
      const target = this.drill.approachSpot ?? this.drill.world.players[0].base;
      groundCircle(g, target.x, target.y, 0.25, 16).stroke({ color: COLORS.predict, width: 1, pixelLine: true });
      groundCircle(g, target.x, target.y, 0.06, 8).fill(COLORS.predict);
    }
    const zone = this.run.done ? undefined : this.run.step.zone;
    if (zone) {
      groundQuad(g, zone.xMin, zone.yMin, zone.xMax, zone.yMax).fill({ color: COLORS.predict, alpha: 0.3 });
      groundQuad(g, zone.xMin, zone.yMin, zone.xMax, zone.yMax).stroke({ color: COLORS.predict, width: 1, alpha: 0.8, pixelLine: true });
    }
    const markers = this.run.done ? undefined : this.run.step.markers;
    if (!markers) return;
    const me = this.drill.world.players[0];
    markers.forEach((m, i) => {
      const current = i === this.marker && !this.toBase;
      groundCircle(g, m.x, m.y, 0.35, 16).stroke({ color: current ? COLORS.predict : 0xffffff, width: 1, alpha: current ? 1 : 0.25, pixelLine: true });
      if (current) groundCircle(g, m.x, m.y, 0.18, 12).fill({ color: COLORS.predict, alpha: 0.5 });
    });
    if (this.toBase) groundCircle(g, me.base.x, me.base.y, 0.5, 20).stroke({ color: COLORS.predict, width: 1, pixelLine: true });
  }

  // ---------- Текст уроку ----------

  private hint(): string {
    if (this.run.done) return 'Урок пройдено.';
    const text = withButtons(hintFor(this.run.step, this.device), this.device, (b) => `<kbd>${b}</kbd>`);
    if (!this.run.step.markers) return text;
    return `${text}<br><span class="sub">${this.toBase ? 'Тепер — назад на базу.' : 'Біжи до позначки.'}</span>`;
  }

  private counter(): string {
    const r = this.run;
    if (r.done) return '';
    if (this.slow) return '<span class="warn">Повільний режим (T): спроби не зараховуються</span>';
    if (r.practice) {
      const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');
      const court = r.shots ? ` · у корт ${pct(r.inCourt, r.shots)}` : '';
      return `${r.step.goal}: ${r.successes} з ${r.attempts} (${pct(r.successes, r.attempts)}) · серія ${r.streak}, рекорд ${r.bestStreak}${court}`;
    }
    const of = r.step.of ? ` <span class="sub">з останніх ${r.step.of}</span>` : '';
    const tip = r.tip ? `<div class="tip">${withButtons(tipText(r.tip, this.device), this.device, (b) => `<kbd>${b}</kbd>`)}</div>` : '';
    const skip = r.canSkip ? `<div class="sub">Не виходить? ${this.device === 'kb' ? '<kbd>Esc</kbd>' : 'Пауза'} → «Пропустити урок»</div>` : '';
    return `${r.step.goal}: <b>${r.have} / ${r.step.need}</b>${of}${tip}${skip}`;
  }

  private demoLine(): string {
    const keys = this.demoKeys ? withButtons(this.demoKeys, this.device, (b) => `<kbd class="on">${b}</kbd>`) : '—';
    const stop = this.device === 'touch' ? 'торкнись екрана' : 'будь-яка кнопка';
    return `<span class="warn">Показ ШІ · 0.5× · без заліку</span> · ${stop} — спробувати самому<br>Натискає: ${keys}`;
  }

  private renderHud(): void {
    this.guideTouch();
    const r = this.run;
    const steps = r.lesson.steps.length;
    const where = steps > 1 ? `крок ${r.stepIndex + 1}/${steps}${r.practice ? ` · ${this.device === 'kb' ? '<kbd>F</kbd>' : 'пауза'} — інший крок` : ''}` : '';
    this.hud.innerHTML = `
      <div class="t">${this.title}${where ? ` <span class="sub">· ${where}</span>` : ''}</div>
      <div class="h">${this.hint()}</div>
      <div class="c">${this.drill.demo ? 'Показ ШІ · без заліку' : this.drill.autopilot ? this.demoLine() : this.counter()}</div>`;
    if (this.drill.timingLesson && !r.done) {
      const last = this.drill.last?.contact;
      this.hud.insertAdjacentHTML('beforeend', `
        <div class="cue"></div>
        <button type="button">${this.drill.demo ? 'Пропустити показ' : '▶ ШІ · удар на 100%'}</button>
        ${last ? `Сила ${Math.round(last.power * 100)}% · якість ${Math.round(last.quality * 100)}%` : ''}`);
      this.hud.querySelector('button')!.onclick = () => {
        this.drill.demo = !this.drill.demo;
        this.drill.restart();
        this.renderHud();
      };
    }
  }

  // ---------- Керування й панель ----------

  onKey(e: KeyboardEvent): boolean {
    if (e.code === 'KeyF' && this.run.practice && this.run.lesson.steps.length > 1) {
      this.nextStep();
      return true;
    }
    if (e.code === 'KeyR') {
      this.restartStep();
      return true;
    }
    if (e.code === 'KeyV') return this.drill.onKey(e);
    return false;
  }

  touchActions(): TouchAction[] {
    const steps = this.run.lesson.steps.length;
    return [
      { label: 'Почати крок заново', run: () => this.restartStep(), resume: true },
      ...(!this.run.done && hasDemo(this.run.step) ? [{ label: 'Показати (ШІ)', run: () => this.startDemo(), resume: true }] : []),
      ...(this.run.canSkip ? [{ label: 'Пропустити урок', run: () => this.skip(), resume: true }] : []),
      ...(this.run.practice && steps > 1 ? [{ label: `Крок ${this.run.stepIndex + 1}/${steps} → наступний`, run: () => this.nextStep(), resume: true }] : []),
      // resume: інакше пауза знову з'явиться поверх меню.
      { label: 'До списку уроків', run: () => this.opts.onExitToList(), resume: true },
    ];
  }

  panelHtml(): string {
    const r = this.run;
    const steps = r.lesson.steps
      .map((s, i) => {
        const mark = r.practice ? (i === r.stepIndex ? '›' : '·') : i < r.stepIndex || r.done ? '<span class="ok">✓</span>' : i === r.stepIndex ? '›' : '·';
        return `<li>${mark} ${withButtons(hintFor(s, this.device), this.device, (b) => `<kbd>${b}</kbd>`)}</li>`;
      })
      .join('');
    const a = this.drill.world.assist[0];
    const on = (b: boolean) => (b ? '<span class="ok">увімк.</span>' : '<span class="sub">вимк.</span>');
    return `
      <p>${r.lesson.summary}</p>
      <h2>Кроки</h2>
      <ul class="keys">${steps}</ul>
      ${this.drill.timingLesson ? '<p>Сила залежить від часу утримання. Повний заряд зберігається. Для 100% якості потрібні точний момент, рівновага й зручна позиція. У матчі спершу зупинись так, щоб волан опускався приблизно за 40 см перед тобою, з боку сітки, потім заряджай удар.</p>' : ''}
      <h2>Асисти уроку</h2>
      <dl class="stats">
        <dt>Асист таймінгу</dt><dd>${on(a.autoTiming)}</dd>
        <dt>Авто-повернення</dt><dd>${on(a.autoReturn)}</dd>
        <dt>Авто split-step</dt><dd>${on(this.drill.autoSplit)}</dd>
      </dl>
      <p class="sub">Лише на час уроку: твої налаштування не змінюються.</p>
      <h2>Керування</h2>
      <ul class="keys">
        ${r.practice && r.lesson.steps.length > 1 ? '<li><kbd>F</kbd> інший крок</li>' : ''}
        <li><kbd>R</kbd> почати крок заново</li>
        ${hasDemo(r.step ?? r.lesson.steps[0]) ? '<li><kbd>Esc</kbd> → «Показати»: ШІ зіграє крок за тебе</li>' : ''}
        <li><kbd>Esc</kbd> пауза: там же — до списку уроків</li>
        <li><kbd>V</kbd> зона досяжності</li>
      </ul>`;
  }

  // ---------- Решта — як у тренуванні ----------

  onViewportChange(): void {
    this.drill.onViewportChange();
  }

  cameraPoints() {
    return this.drill.cameraPoints();
  }

  usesTouch(): boolean {
    return this.drill.usesTouch();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('pointerdown', this.onPointerDown);
    if (this.device === 'touch') touchPad().guide([], false, null);
    this.hud.remove();
  }
}
