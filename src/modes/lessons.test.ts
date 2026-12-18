import { describe, expect, it } from 'vitest';
import { SHOT_PRESETS } from '../sim/shotPresets';
import { inSinglesCourt } from '../sim/constants';
import type { PlayerSettings } from '../ui/settings';
import { emptyProgress, lessonProgress, loadProgress, markLesson, nextLessonId, resetProgress, saveProgress } from '../ui/tutorialProgress';
import { FEED_MOTION } from './drillFeeds';
import { AIM_ZONES, LESSONS, LessonRun, SKIP_AFTER, type ShotAttempt, errorOf, hasDemo, hintFor, isRallyLesson, tipText, touchCues, isReady, lessonAssists, lessonById, lessonsFor, withButtons } from './lessons';
import { AI_LEVELS, AiPlayer } from '../ai/aiPlayer';
import { World } from '../sim/world';
import { v3 } from '../sim/vec3';

const tutorialSource = import.meta.glob<string>('./tutorial.ts', { query: '?raw', import: 'default', eager: true });

const ready = LESSONS.filter(isReady);
const good: ShotAttempt = { outcome: 'in', timing: 'good', power: 0.9, split: 'none', family: 'high', landing: { x: -2, y: -6 }, shot: 'clear', lunged: false, deceived: false, ready: true };
const late: ShotAttempt = { outcome: 'out', timing: 'late', power: 0.9, split: 'none', family: 'soft', landing: { x: 3, y: -1 }, shot: 'drop', lunged: false, deceived: false, ready: true };

describe('S008 lessons', () => {
  it('S008-I1: lessons feed only existing robot presets and set only player assists', () => {
    const presets = new Set(SHOT_PRESETS.map((p) => p.id));
    for (const l of LESSONS) {
      expect(Object.keys(l.assists).sort()).toEqual(['autoReturn', 'autoSplit', 'autoTiming']);
      for (const s of l.steps) for (const f of Array.isArray(s.feeds) ? s.feeds : []) {
        expect(f in FEED_MOTION, `${l.id}: ${f}`).toBe(true);
        expect(presets.has(f), `${l.id}: ${f}`).toBe(true);
      }
    }
  });

  it('S008-I2: a lesson never writes the saved player settings', () => {
    const settings: PlayerSettings = { autoTiming: true, autoReturn: true, autoSplit: false };
    const before = JSON.stringify(settings);
    for (const l of LESSONS) {
      const a = lessonAssists(l, false);
      a.autoTiming = !a.autoTiming;
      expect(a).not.toBe(l.assists);
    }
    expect(JSON.stringify(settings)).toBe(before);
    // Режим навчання не отримує налаштувань і не зберігає їх.
    const src = Object.values(tutorialSource)[0];
    expect(src).toBeTruthy();
    expect(src).not.toMatch(/saveSettings|PlayerSettings|badminton\.settings/);
  });

  it('S008-I3: attempts in slow motion or a demo are not counted', () => {
    const run = new LessonRun(lessonById(2)!, false);
    for (let i = 0; i < 10; i++) expect(run.record(true, { slow: true })).toBe('ignored');
    expect(run.attempts).toBe(0);
    expect(run.stepIndex).toBe(0);
  });

  it('S008-I4: a lesson and its practice share steps, feeds and judging', () => {
    for (const l of ready) {
      const lesson = new LessonRun(l, false);
      const practice = new LessonRun(l, true);
      for (let i = 0; i < l.steps.length; i++) {
        lesson.goTo(i);
        practice.goTo(i);
        expect(practice.step).toBe(lesson.step);
        for (const a of [good, late]) expect(practice.judge(a)).toBe(lesson.judge(a));
      }
    }
  });

  it('S008-I5: a passed lesson stays passed until the progress is reset', () => {
    const p = emptyProgress();
    markLesson(p, 2, 'skipped');
    expect(lessonProgress(p, 2).status).toBe('skipped');
    markLesson(p, 2, 'passed', [4, 9]);
    markLesson(p, 2, 'skipped', [3, 12]);
    expect(lessonProgress(p, 2)).toEqual({ status: 'passed', best: [3, 9] });
    p.firstRun = 'play';
    resetProgress(p);
    expect(lessonProgress(p, 2).status).toBe('new');
    expect(p.firstRun).toBe('play');
  });

  it('a step passes at "need of the last of" and the lesson finishes after the last step', () => {
    const run = new LessonRun(lessonById(2)!, false);
    expect(run.record(true, { slow: false })).toBe('counted');
    expect(run.record(false, { slow: false })).toBe('counted');
    run.record(true, { slow: false });
    expect(run.record(true, { slow: false })).toBe('step-done');
    expect(run.finished).toEqual([4]);
    // 5 із 8: старі невдачі випадають із вікна.
    for (let i = 0; i < 4; i++) run.record(false, { slow: false });
    for (let i = 0; i < 4; i++) expect(run.record(true, { slow: false })).toBe('counted');
    expect(run.record(true, { slow: false })).toBe('lesson-done');
    expect(run.record(true, { slow: false })).toBe('ignored');
  });

  it('practice never finishes and keeps live stats', () => {
    const run = new LessonRun(lessonById(2)!, true);
    for (let i = 0; i < 20; i++) expect(run.record(i % 3 !== 0, { slow: false, inCourt: true })).toBe('counted');
    expect(run.attempts).toBe(20);
    expect(run.bestStreak).toBe(2);
    expect(run.inCourt).toBe(20);
  });

  it('the course points at the first lesson not passed or skipped', () => {
    const p = emptyProgress();
    const ids = LESSONS.map((l) => l.id);
    expect(nextLessonId(p, ids)).toBe(1);
    markLesson(p, 1, 'passed');
    markLesson(p, 2, 'skipped');
    expect(nextLessonId(p, ids)).toBe(3);
  });

  it('progress survives a save and a load', () => {
    const mem = new Map<string, string>();
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const p = emptyProgress();
    p.firstRun = 'tutorial';
    markLesson(p, 1, 'passed', [4]);
    saveProgress(p, store);
    expect(loadProgress(store)).toEqual(p);
    expect(loadProgress({ getItem: () => '{broken', setItem: () => {} })).toEqual(emptyProgress());
  });

  it('hints name the buttons of the device in use', () => {
    expect(withButtons('Тисни [high]', 'kb')).toBe('Тисни J');
    expect(withButtons('Тисни [high]', 'pad', (b) => `<kbd>${b}</kbd>`)).toBe('Тисни <kbd>A</kbd>');
    expect(withButtons('[move] і [nope]', 'touch')).toBe('джойстик і [nope]');
    expect(lessonAssists(lessonById(6)!, true).autoSplit).toBe(true);
  });

  it('lesson 3 counts only the asked-for button, and only in the court', () => {
    const run = new LessonRun(lessonById(3)!, false);
    const families = ['high', 'soft', 'power', 'flat'] as const;
    families.forEach((f, i) => {
      run.goTo(i);
      for (const other of families) expect(run.judge({ ...good, family: other }), `${f}/${other}`).toBe(other === f);
      expect(run.judge({ ...good, family: f, outcome: 'out' })).toBe(false);
    });
  });

  it('lesson 4 zones lie in the opponent court and count only their own landings', () => {
    for (const z of Object.values(AIM_ZONES)) {
      for (const [x, y] of [[z.xMin, z.yMin], [z.xMax, z.yMax]]) expect(inSinglesCourt(x * 0.99, y * 0.99 - 0.001)).toBe(true);
      expect(z.yMax).toBeLessThanOrEqual(0);
    }
    const run = new LessonRun(lessonById(4)!, false);
    const leftDeep = { ...good, landing: { x: -2, y: -6 } };
    const rightDeep = { ...good, landing: { x: 2, y: -6 } };
    const short = { ...good, landing: { x: 0.5, y: -1.5 } };
    expect([leftDeep, rightDeep, short].map((a) => run.judge(a))).toEqual([true, false, false]);
    run.goTo(1);
    expect([leftDeep, rightDeep, short].map((a) => run.judge(a))).toEqual([false, true, false]);
    run.goTo(2);
    expect([leftDeep, rightDeep, short].map((a) => run.judge(a))).toEqual([false, false, true]);
  });

  it('lesson 5 serves must land diagonally in the receiving box with the right button', () => {
    const run = new LessonRun(lessonById(5)!, false);
    const serve = (family: 'high' | 'soft', x: number, y: number, outcome: ShotAttempt['outcome'] = 'in'): ShotAttempt => ({ ...good, family, outcome, landing: { x, y } });
    expect(run.step.feeds).toBe('serve');
    expect(run.judge(serve('high', -1.5, -6))).toBe(true);
    expect(run.judge(serve('high', 1.5, -6))).toBe(false); // не навскіс
    expect(run.judge(serve('soft', -1.5, -6))).toBe(false); // не та кнопка
    expect(run.judge(serve('high', -1.5, -1.0))).toBe(false); // не долетіла до лінії короткої подачі
    run.goTo(1);
    expect(run.judge(serve('soft', -1.0, -2.3))).toBe(true);
    expect(run.judge(serve('soft', -1.0, -2.3, 'net'))).toBe(false);
    run.goTo(2);
    expect(run.step.feeds).toEqual(['serve-high', 'serve-short']);
    expect(run.judge({ ...good, family: 'soft' })).toBe(true);
  });

  it('lesson 6 counts split-step timing; it is hidden on touch, where split-step is automatic', () => {
    const run = new LessonRun(lessonById(6)!, false);
    expect(['perfect', 'good', 'early', 'late', 'none'].map((split) => run.judge({ ...late, split: split as ShotAttempt['split'] }))).toEqual([true, true, false, false, false]);
    expect(lessonsFor(true).map((l) => l.id)).not.toContain(6);
    expect(lessonsFor(false).map((l) => l.id)).toContain(6);
  });

  it('lesson 7 counts lunges and jump smashes in the court', () => {
    const run = new LessonRun(lessonById(7)!, false);
    expect(run.judge({ ...good, lunged: true })).toBe(true);
    expect(run.judge({ ...good, lunged: false })).toBe(false);
    expect(run.judge({ ...good, lunged: true, outcome: 'net' })).toBe(false);
    run.goTo(1);
    expect(run.judge({ ...good, family: 'power', shot: 'smash-jump' })).toBe(true);
    expect(run.judge({ ...good, family: 'power', shot: 'smash' })).toBe(false);
  });

  it('lesson 8 asks for block, counter-drive and lift in turn', () => {
    const run = new LessonRun(lessonById(8)!, false);
    (['soft', 'flat', 'high'] as const).forEach((f, i) => {
      run.goTo(i);
      expect(run.step.feeds).toEqual(['smash']);
      expect(run.judge({ ...good, family: f })).toBe(true);
      expect(run.judge({ ...good, family: f === 'soft' ? 'high' : 'soft' })).toBe(false);
    });
  });

  it('a demo presses the button its step asks for', () => {
    for (const l of LESSONS) for (const s of l.steps) {
      if (!hasDemo(s) || !s.demo || !s.demo.family) continue;
      expect(s.judge?.({ ...good, family: s.demo.family, shot: s.demo.jump ? 'smash-jump' : s.demo.slice ? 'slice-drop' : good.shot, lunged: true, deceived: !!s.demo.deceive }), `${l.name}: ${s.goal}`).toBe(true);
    }
    expect(LESSONS.filter((l) => l.autoDemo).map((l) => l.id)).toEqual([6, 7, 8]);
    expect(hasDemo(lessonById(1)!.steps[0])).toBe(false);
  });

  it('the AI plays as usual unless a demo forces its button', () => {
    const seeded = () => {
      let x = 7;
      return () => ((x = (x * 16807) % 2147483647) / 2147483647);
    };
    const choose = (force: AiPlayer['force']) => {
      const ai = new AiPlayer(new World(), 1, AI_LEVELS.hard, seeded());
      ai.force = force;
      return Array.from({ length: 20 }, (_, i) => (ai as unknown as { chooseShot(c: unknown): { family: string; jump: boolean } }).chooseShot(v3(0.3, 5 - i * 0.2, 2.6)));
    };
    const plain = choose(null);
    expect(new Set(plain.map((c) => c.family)).size).toBeGreaterThan(1);
    expect(choose({ family: 'soft' }).every((c) => c.family === 'soft')).toBe(true);
    expect(choose({ family: 'power', jump: true }).every((c) => c.family === 'power' && c.jump)).toBe(true);
    expect(choose({ family: 'soft', slice: true, deceive: true }).every((c) => (c as unknown as { slice: boolean; deception: boolean }).slice && (c as unknown as { deception: boolean }).deception)).toBe(true);
    // Без примусу — ті самі рішення (і та сама послідовність випадкових чисел).
    expect(choose(null)).toEqual(plain);
  });

  it('lesson 9 counts slice drops and deceptive shots in the court', () => {
    const run = new LessonRun(lessonById(9)!, false);
    expect(run.judge({ ...good, family: 'soft', shot: 'slice-drop' })).toBe(true);
    expect(run.judge({ ...good, family: 'soft', shot: 'reverse-slice' })).toBe(true);
    expect(run.judge({ ...good, family: 'soft', shot: 'drop' })).toBe(false);
    expect(run.judge({ ...good, shot: 'slice-drop', outcome: 'out' })).toBe(false);
    run.goTo(1);
    expect(run.judge({ ...good, deceived: true })).toBe(true);
    expect(run.judge({ ...good, deceived: false })).toBe(false);
  });

  it('lesson 10 wants 8 in a row in the court without being rushed, with a short pause between feeds', () => {
    const run = new LessonRun(lessonById(10)!, false);
    expect(run.step.rest).toBeLessThan(1);
    expect(run.judge({ ...good, ready: false })).toBe(false);
    for (let i = 0; i < 7; i++) run.record(true, { slow: false });
    run.record(false, { slow: false });
    expect(run.done).toBe(false);
    for (let i = 0; i < 7; i++) expect(run.record(true, { slow: false })).toBe('counted');
    expect(run.record(true, { slow: false })).toBe('lesson-done');
  });

  it('lesson 11: win 3 rallies before the AI wins 5; otherwise the count starts again', () => {
    const l = lessonById(11)!;
    expect(isRallyLesson(l)).toBe(true);
    expect(LESSONS.filter(isRallyLesson).map((x) => x.id)).toEqual([11]);
    const run = new LessonRun(l, false);
    run.record(true, { slow: false });
    run.record(true, { slow: false });
    for (let i = 0; i < 4; i++) expect(run.record(false, { slow: false })).toBe('counted');
    expect([run.have, run.lost]).toEqual([2, 4]);
    expect(run.record(false, { slow: false })).toBe('reset');
    expect([run.have, run.lost]).toEqual([0, 0]);
    // Спроби на кроці лишаються — для «Пропустити».
    expect(run.attempts).toBe(7);
    run.record(true, { slow: false });
    run.record(false, { slow: false });
    run.record(true, { slow: false });
    expect(run.record(true, { slow: false })).toBe('lesson-done');
  });

  it('S008-I3: a rally in slow motion does not count in lesson 11', () => {
    const run = new LessonRun(lessonById(11)!, false);
    for (let i = 0; i < 6; i++) expect(run.record(false, { slow: true })).toBe('ignored');
    expect(run.lost).toBe(0);
  });

  it('names the mistake of a failed attempt', () => {
    expect(errorOf({ ...late, outcome: 'missed', timing: null })).toBe('missed');
    expect(errorOf({ ...late, outcome: 'whiff', timing: null })).toBe('whiff');
    expect(errorOf({ ...late, outcome: 'in' })).toBe('late');
    expect(errorOf({ ...good, timing: 'early' })).toBe('early');
    expect(errorOf({ ...good, ready: false })).toBe('rushed');
    expect(errorOf({ ...good, outcome: 'out' })).toBe('out');
    expect(errorOf({ ...good, outcome: 'net' })).toBe('net');
    expect(errorOf(good)).toBe(null);
  });

  it('a targeted tip shows after 3 identical mistakes in a row and goes away after a success', () => {
    const run = new LessonRun(lessonById(3)!, false);
    const fail = (error: Parameters<LessonRun['record']>[1]['error']) => run.record(false, { slow: false, error });
    fail('late');
    fail('late');
    expect(run.tip).toBe(null);
    fail('late');
    expect(run.tip).toBe('late');
    fail('out');
    expect(run.tip).toBe(null);
    fail('out');
    fail('out');
    expect(run.tip).toBe('out');
    run.record(false, { slow: true, error: 'net' });
    expect(run.tip).toBe('out');
    run.record(true, { slow: false });
    expect(run.tip).toBe(null);
    const practice = new LessonRun(lessonById(3)!, true);
    for (let i = 0; i < 3; i++) practice.record(false, { slow: false, error: 'late' });
    expect(practice.tip).toBe(null);
  });

  it('«Skip» appears after about 20 attempts or 3 minutes on a step, only in a lesson', () => {
    const run = new LessonRun(lessonById(3)!, false);
    for (let i = 0; i < SKIP_AFTER.attempts - 1; i++) run.record(false, { slow: false });
    expect(run.canSkip).toBe(false);
    run.record(false, { slow: false });
    expect(run.canSkip).toBe(true);
    run.restartStep();
    expect(run.canSkip).toBe(false);
    run.tick(SKIP_AFTER.seconds);
    expect(run.canSkip).toBe(true);
    const practice = new LessonRun(lessonById(3)!, true);
    practice.tick(SKIP_AFTER.seconds);
    expect(practice.canSkip).toBe(false);
  });

  it('touch: every lesson shown there asks only for gestures the screen has', () => {
    const onScreen = new Set(['move', 'high', 'soft', 'power', 'flat', 'jump']);
    expect(LESSONS.filter((l) => l.noTouch).map((l) => l.id)).toEqual([6, 9]);
    for (const l of lessonsFor(true)) for (const s of l.steps) {
      const used = [...hintFor(s, 'touch').matchAll(/\[(\w+)\]/g)].map((m) => m[1]);
      expect(used.filter((b) => !onScreen.has(b)), `${l.name}: ${s.goal}`).toEqual([]);
    }
    expect(withButtons(tipText('missed', 'touch'), 'touch')).not.toMatch(/split/i);
    expect(tipText('missed', 'kb')).toMatch(/split/);
  });

  it('touch: the step lights its own buttons, and the stick when it is about moving or aiming', () => {
    const [move] = lessonById(1)!.steps;
    expect(hintFor(move, 'touch')).toMatch(/лівої половини/);
    expect(hintFor(move, 'kb')).toBe(move.hint);
    expect(touchCues(move)).toEqual({ acts: [], stick: true });
    expect(touchCues(lessonById(4)!.steps[0])).toEqual({ acts: ['high'], stick: true });
    expect(touchCues(lessonById(7)!.steps[1])).toEqual({ acts: ['power', 'explosive'], stick: false });
    expect(touchCues(lessonById(8)!.steps[1])).toEqual({ acts: ['flat'], stick: false });
  });

  it('auto-return is off in every lesson: going back to the base is part of the lesson', () => {
    for (const l of LESSONS) for (const touch of [false, true]) expect(lessonAssists(l, touch).autoReturn, `${l.id}`).toBe(false);
  });
});
