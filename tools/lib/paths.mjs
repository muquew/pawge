/**
 * 仓库根目录与常用路径解析辅助
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '../..');
export const DIST_DIR = path.join(ROOT_DIR, 'dist');
export const TOOLS_DIR = path.join(ROOT_DIR, 'tools');
