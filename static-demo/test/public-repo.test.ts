// @vitest-environment node
import { existsSync, globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../..');
const pages = [...globSync('*.md', { cwd: ROOT }), ...globSync('docs/**/*.md', { cwd: ROOT }), 'static-demo/README.md'];

it('has no link to a file that is not in this repository', () => {
  const broken = pages.flatMap((page) => [...readFileSync(path.join(ROOT, page), 'utf8').matchAll(/\]\(([^)\s#]+)[^)]*\)/g)]
    .map((m) => m[1]!).filter((to) => !/^\w+:/.test(to) && !existsSync(path.resolve(ROOT, path.dirname(page), to))).map((to) => `${page}: ${to}`));
  expect(pages.length).toBeGreaterThan(6);
  expect(broken).toEqual([]);
});

it('claims no operation that has not been shown, and no live station data', () => {
  for (const page of pages) expect(readFileSync(path.join(ROOT, page), 'utf8'), page).not.toContain('24/7');
  expect(readFileSync(path.join(ROOT, 'static-demo/public/licences.txt'), 'utf8')).toContain('Station data: none from the real network');
});
