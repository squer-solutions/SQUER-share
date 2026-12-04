import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FINDING_CODES } from '../src/domain/findings.js';
import { inspectFile } from '../src/domain/inspect.js';
import { parseVariant } from '../src/domain/variants.js';

/**
 * The cases shared with the check of the Claude skill (scripts/test_check_export.py reads the same
 * files), so the report at upload and the check before the export cannot drift apart.
 */
const folder = fileURLToPath(new URL('../../tests/fixtures/inspect/', import.meta.url));

interface Case {
  file: string;
  variant: string;
  codes: string[];
}

const expected: { apiOnly: string[]; cases: Case[] } = JSON.parse(readFileSync(`${folder}expected.json`, 'utf8'));

describe('shared cases of the HTML check', () => {
  it.each(expected.cases)('$file as $variant', ({ file, variant, codes }) => {
    const slot = parseVariant(variant);
    expect(slot).toBeDefined();
    const findings = inspectFile(file, 'text/html; charset=utf-8', readFileSync(`${folder}${file}`), slot);
    expect(findings.map((item) => item.code).sort()).toEqual([...codes].sort());
  });

  it('names only known codes', () => {
    const known: readonly string[] = FINDING_CODES;
    for (const code of [...expected.apiOnly, ...expected.cases.flatMap((item) => item.codes)]) expect(known).toContain(code);
  });
});
