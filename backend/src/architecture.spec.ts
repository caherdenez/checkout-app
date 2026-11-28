import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory()
      ? files(path)
      : path.endsWith('.ts') && !path.endsWith('.spec.ts')
        ? [path]
        : [];
  });

const imports = (file: string) =>
  [...readFileSync(file, 'utf8').matchAll(/from\s+'([^']+)'/g)].map(
    (m) => m[1],
  );

/** The dependency rule: inner layers never import outer ones or frameworks. */
describe('hexagonal architecture', () => {
  const FRAMEWORKS = [
    '@nestjs',
    'drizzle-orm',
    'pg',
    'express',
    'class-validator',
    'class-transformer',
  ];

  it.each([
    ['domain', ['../application', '../infrastructure', ...FRAMEWORKS]],
    ['application', ['../infrastructure', ...FRAMEWORKS]],
  ])('%s does not depend on outer layers or frameworks', (layer, forbidden) => {
    const offenders = files(join('src', layer)).flatMap((file) =>
      imports(file)
        .filter((i) =>
          forbidden.some(
            (f) =>
              i === f ||
              i.startsWith(`${f}/`) ||
              i.includes(f.startsWith('..') ? f.slice(3) : '\0'),
          ),
        )
        .map((i) => `${file} -> ${i}`),
    );
    expect(offenders).toEqual([]);
  });

  it('use cases return Results and never throw', () => {
    const offenders = files(join('src')).filter(
      (f) =>
        /src\/(domain|application)\//.test(f) &&
        /\bthrow\b/.test(readFileSync(f, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});
