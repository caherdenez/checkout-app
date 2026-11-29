import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import ts from 'typescript';

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory()
      ? files(path)
      : path.endsWith('.ts') && !path.endsWith('.spec.ts')
        ? [path]
        : [];
  });

const frameworks = [
  '@nestjs',
  'drizzle-orm',
  'pg',
  'express',
  'class-validator',
  'class-transformer',
];

/** Inspect actual syntax, including re-exports and literal dynamic imports, not comments or strings. */
function inspect(
  source: string,
  file: string,
  layer: 'domain' | 'application',
) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const violations: string[] = [];
  const forbiddenDirectories =
    layer === 'domain'
      ? ['src/application', 'src/infrastructure']
      : ['src/infrastructure'];
  const checkImport = (specifier: string) => {
    const forbiddenPackage = frameworks.some(
      (name) => specifier === name || specifier.startsWith(`${name}/`),
    );
    const target =
      specifier.startsWith('.') || isAbsolute(specifier)
        ? resolve(dirname(file), specifier)
        : resolve(specifier);
    const forbiddenLayer = forbiddenDirectories.some((directory) => {
      const root = resolve(directory);
      return target === root || target.startsWith(root + sep);
    });
    if (forbiddenPackage || forbiddenLayer)
      violations.push(`import ${specifier}`);
  };
  const visit = (node: ts.Node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      checkImport(node.moduleSpecifier.text);
    }
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) &&
          node.expression.text === 'require'))
    ) {
      const arg = node.arguments[0];
      if (arg && ts.isStringLiteral(arg)) checkImport(arg.text);
      else violations.push('non-literal module loading');
    }
    if (ts.isThrowStatement(node)) violations.push('throw statement');
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return violations;
}

describe('hexagonal architecture and typed errors', () => {
  it.each(['domain', 'application'] as const)(
    '%s depends inward and does not throw',
    (layer) => {
      const violations = files(join('src', layer)).flatMap((file) =>
        inspect(readFileSync(file, 'utf8'), file, layer).map(
          (issue) => `${file}: ${issue}`,
        ),
      );
      expect(violations).toEqual([]);
    },
  );

  it.each([
    ["import '@nestjs/common'", 'import @nestjs/common'],
    [
      'export * from "../../infrastructure/http"',
      'import ../../infrastructure/http',
    ],
    [
      'const x = import("../../infrastructure/http")',
      'import ../../infrastructure/http',
    ],
    ['const x = require("pg")', 'import pg'],
    ['throw new Error("failure")', 'throw statement'],
    ['import(moduleName)', 'non-literal module loading'],
  ])('detects a boundary violation: %s', (source, expected) => {
    expect(
      inspect(source, 'src/application/use-cases/example.ts', 'application'),
    ).toContain(expected);
  });

  it('ignores comments and string literals and allows domain imports', () => {
    const source = `// throw new Error('not code')\nconst message = 'throw';\nimport { x } from '../../domain/entities';`;
    expect(
      inspect(source, 'src/application/use-cases/example.ts', 'application'),
    ).toEqual([]);
  });

  it('blocks domain importing application', () => {
    expect(
      inspect(
        "import '../application/ports'",
        'src/domain/example.ts',
        'domain',
      ),
    ).toContain('import ../application/ports');
  });
});
