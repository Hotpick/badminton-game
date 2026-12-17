import { describe, expect, it } from 'vitest';

// Checks the spec registry (docs/specs/README.md): INDEX ↔ files, statuses, invariant ↔ test ids.

// Vite needs the options as a literal in each call.
const docs = import.meta.glob<string>('../../docs/specs/*.md', { query: '?raw', import: 'default', eager: true });
const tests = import.meta.glob<string>('../**/*.test.ts', { query: '?raw', import: 'default', eager: true });

const base = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const specFiles = Object.keys(docs).map(base).filter((f) => /^S\d{3}-.+\.md$/.test(f));
const index = Object.entries(docs).find(([p]) => base(p) === 'INDEX.md')?.[1] ?? '';
const rows = index
  .split('\n')
  .filter((l) => /^\|\s*S\d{3}\s*\|/.test(l))
  .map((l) => l.split('|').map((c) => c.trim()))
  .map((c) => ({ id: c[1], status: c[3], spec: c[5] }));

const STATUS = /^(planned|approved|done|dropped|superseded by S\d{3})$/;
const ID = /S\d{3}-I\d+/g;

/** Invariant ids a spec defines, and which of them are manual. */
function invariants(text: string) {
  const defined = new Map<string, boolean>();
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*- \*\*(S\d{3}-I\d+)\*\*(.*)$/);
    if (m) defined.set(m[1], /^\s*\((manual|вручну)\)/.test(m[2]));
  }
  return defined;
}

const defined = new Map<string, boolean>();
/** Invariants of a `planned` spec: no code yet, so no test is required. */
const planned = new Set<string>();
for (const [p, text] of Object.entries(docs)) {
  if (!specFiles.includes(base(p))) continue;
  const isPlanned = rows.find((r) => r.spec.includes(`(${base(p)})`))?.status === 'planned';
  for (const [id, manual] of invariants(text)) {
    defined.set(id, manual);
    if (isPlanned) planned.add(id);
  }
}
const used = new Set(Object.values(tests).flatMap((t) => t.match(ID) ?? []));

describe('spec registry', () => {
  it('every spec file has an INDEX row and every linked spec exists', () => {
    expect(rows.length && specFiles.length && defined.size && Object.keys(tests).length).toBeGreaterThan(0);
    for (const f of specFiles) expect(rows.some((r) => r.spec.includes(`(${f})`)), `${f} is not in INDEX.md`).toBe(true);
    for (const r of rows) {
      const link = r.spec.match(/\((S\d{3}-[^)]+\.md)\)/)?.[1];
      if (link) expect(specFiles, `INDEX row ${r.id} links to a missing file`).toContain(link);
      else expect(r.spec, `INDEX row ${r.id} needs a spec link or a legacy pointer`).toMatch(/^(legacy|спадкова):/);
    }
  });

  it('ids are unique and statuses are valid', () => {
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
    for (const r of rows) expect(r.status, `${r.id}`).toMatch(STATUS);
  });

  it('a spec file header matches its INDEX row', () => {
    for (const [p, text] of Object.entries(docs)) {
      const f = base(p);
      if (!specFiles.includes(f)) continue;
      const row = rows.find((r) => r.spec.includes(`(${f})`));
      expect(text.split('\n')[0], f).toMatch(new RegExp(`^# ${row?.id} `));
      expect(text, `${f}: Status line differs from INDEX`).toMatch(new RegExp(`^(Status|Статус): ${row?.status} `, 'm'));
    }
  });

  it('every invariant without (manual) has a test with its id', () => {
    const missing = [...defined].filter(([id, manual]) => !manual && !planned.has(id) && !used.has(id)).map(([id]) => id);
    expect(missing).toEqual([]);
  });

  it('tests name only invariants that a spec defines', () => {
    expect([...used].filter((id) => !defined.has(id))).toEqual([]);
  });
});
