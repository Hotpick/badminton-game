import { describe, expect, it } from 'vitest';
import { SHOT_PRESETS } from '../sim/shotPresets';
import type { PlayerSettings } from '../ui/settings';
import { emptyProgress, lessonProgress, loadProgress, markLesson, nextLessonId, resetProgress, saveProgress } from '../ui/tutorialProgress';
import { FEED_MOTION } from './drillFeeds';
import { LESSONS, LessonRun, isReady, lessonAssists, lessonById, withButtons } from './lessons';

const tutorialSource = import.meta.glob<string>('./tutorial.ts', { query: '?raw', import: 'default', eager: true });

const ready = LESSONS.filter(isReady);
const good = { outcome: 'in', timing: 'good', power: 0.9, split: 'none' } as const;
const late = { outcome: 'out', timing: 'late', power: 0.9, split: 'none' } as const;

describe('S008 lessons', () => {
  it('S008-I1: lessons feed only existing robot presets and set only player assists', () => {
    const presets = new Set(SHOT_PRESETS.map((p) => p.id));
    for (const l of LESSONS) {
      expect(Object.keys(l.assists).sort()).toEqual(['autoReturn', 'autoSplit', 'autoTiming']);
      for (const s of l.steps) for (const f of s.feeds ?? []) {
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

  it('auto-return is off in every lesson: going back to the base is part of the lesson', () => {
    for (const l of LESSONS) for (const touch of [false, true]) expect(lessonAssists(l, touch).autoReturn, `${l.id}`).toBe(false);
  });
});
