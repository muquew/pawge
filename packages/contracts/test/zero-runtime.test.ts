import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/** 蓝图 1.3：contracts 为纯 TS 类型，0 运行时代码。逐个顶层语句检查，只允许类型层面的声明。 */
const srcDir = path.resolve(import.meta.dirname, '../src');

function runtimeStatements(file: string): string[] {
  const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const bad: string[] = [];
  for (const st of sf.statements) {
    if (ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st)) continue;
    if (ts.isImportDeclaration(st) && st.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword) continue;
    if (ts.isExportDeclaration(st) && st.isTypeOnly) continue;
    bad.push(`${path.basename(file)}:${sf.getLineAndCharacterOfPosition(st.getStart()).line + 1} ${ts.SyntaxKind[st.kind]}`);
  }
  return bad;
}

describe('@pawge/contracts 零运行时', () => {
  const files = readdirSync(srcDir).filter((f) => f.endsWith('.ts')).map((f) => path.join(srcDir, f));

  it('存在契约源文件', () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it.each(files.map((f) => [path.basename(f), f]))('%s 只含类型声明', (_name, file) => {
    expect(runtimeStatements(file)).toEqual([]);
  });
});
