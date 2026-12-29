// @ts-check
/** 打印某个版本的发布说明（CHANGELOG.md 里的那一段）：node tools/release/notes.mjs 1.0.0 */
import { readFile } from 'node:fs/promises';
import { notesFor } from './plan.mjs';

const version = process.argv[2];
if (version === undefined) throw new Error('用法：node tools/release/notes.mjs <版本号>');
process.stdout.write(notesFor(await readFile(new URL('../../CHANGELOG.md', import.meta.url), 'utf8'), version));
