/**
 * 宠物包标准校验工具
 * 用法：
 *   node tools/pack/validate.mjs pets/bookmark/petpack.json
 *   node tools/pack/validate.mjs --all
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT_DIR } from '../lib/paths.mjs';

const REQUIRED_PIVOTS = [
  'bodyPivot',
  'legLPivot',
  'legRPivot',
  'armLPivot',
  'armRPivot',
  'facePivot',
  'clipPivot',
];

const REQUIRED_PARTS = ['body', 'armL', 'armR', 'legL', 'legR'];
const VALID_EYE_STYLES = new Set(['open', 'closed_sleepy', 'closed_happy', 'dizzy']);
const BUILTIN_MOUTHS = new Set(['smile', 'happy', 'sad', 'surprised', 'angry', 'cat', 'wavy', 'smug', 'thinking']);
const BUILTIN_POSES = new Set([
  'stand', 'sit', 'sleep_enter', 'sleep', 'sleep_wake', 'drag',
  'climb', 'jump', 'fall', 'land', 'toss', 'peek',
  'read', 'yawn_stretch', 'look_around', 'flutter', 'happy_hop', 'startle', 'wave',
  'groom_enter', 'groom', 'groom_exit',
  'eat_enter', 'eat', 'eat_exit',
  'bounce_enter', 'bounce', 'bounce_exit',
  'pounce_enter', 'pounce', 'pounce_exit',
  'cast_enter', 'cast', 'cast_exit',
  'climb_edge', 'climb_hold', 'climb_crest',
  'cover_eyes',
]);
const VALID_SKILL_ELEMENTS = new Set([
  'fire', 'water', 'electric', 'ice', 'wind', 'shadow', 'light', 'gravity', 'sound', 'data',
]);
const VALID_EFFECT_KINDS = new Set([
  'shake', 'grow', 'attract', 'glow', 'freeze', 'pixelate',
  'burst', 'ripple', 'bloom', 'burn', 'shock', 'shadow-stretch', 'sparkle',
]);

export function validatePetPack(pack, baseDir = null) {
  const errors = [];
  const warnings = [];

  if (!pack || typeof pack !== 'object' || Array.isArray(pack)) {
    return { valid: false, errors: ['宠物包根节点必须是 JSON 对象'], warnings };
  }

  // 0. 格式版本
  if (pack.formatVersion !== 1) {
    errors.push(`formatVersion 必须为 1，当前为 ${JSON.stringify(pack.formatVersion)}`);
  }

  // 1. 元信息
  if (typeof pack.id !== 'string' || !/^[a-z0-9_-]+$/.test(pack.id)) {
    errors.push(`id 必须为小写字母/数字/下划线/短横线，当前为 ${JSON.stringify(pack.id)}`);
  }
  if (typeof pack.name !== 'string' || !pack.name.trim()) {
    errors.push('name 必须为非空字符串');
  }

  // 2. viewBox
  const vb = pack.viewBox;
  if (!vb || typeof vb.width !== 'number' || typeof vb.height !== 'number' || typeof vb.originX !== 'number' || typeof vb.originY !== 'number') {
    errors.push('viewBox 必须包含数字字段 width / height / originX / originY');
  }

  // 3. palette
  const pal = pack.palette;
  if (!pal || typeof pal.body !== 'string' || typeof pal.stroke !== 'string' || typeof pal.strokeWidth !== 'number') {
    errors.push('palette 必须包含 body / stroke / strokeWidth');
  }

  // 4. rig（标准一体骨骼枢轴：bodyPivot 为相对地面的身体根枢轴，其余四肢与五官枢轴相对 bodyPivot）
  const rig = pack.rig;
  if (!rig || typeof rig !== 'object') {
    errors.push('缺少 rig 骨骼枢轴配置');
  } else {
    for (const key of REQUIRED_PIVOTS) {
      const p = rig[key];
      if (!p || typeof p.x !== 'number' || typeof p.y !== 'number' || Number.isNaN(p.x) || Number.isNaN(p.y)) {
        errors.push(`rig.${key} 必须包含有效数字 { x, y }`);
      }
    }
    if (typeof rig.eyeSpan !== 'number' || rig.eyeSpan <= 0) {
      errors.push('rig.eyeSpan 必须为正数');
    }
  }

  // 5. parts（矢量部件或本地图片切件）
  const parts = pack.parts;
  const customMouthNames = new Set(Object.keys(parts?.customMouths ?? {}));
  if (!parts || typeof parts !== 'object') {
    errors.push('缺少 parts 部件定义');
  } else {
    if (parts.bodyLower !== undefined || parts.bodyUpper !== undefined) {
      errors.push('身体已统一为整片部件 parts.body，不得保留已废弃的 bodyLower / bodyUpper');
    }
    for (const slot of REQUIRED_PARTS) {
      if (!Array.isArray(parts[slot]) || parts[slot].length === 0) {
        errors.push(`parts.${slot} 不能为空数组`);
      }
    }
    for (const [slot, items] of Object.entries(parts)) {
      if (!Array.isArray(items)) continue;
      items.forEach((item, idx) => {
        if (item.type === 'image' || item.tag === 'image') {
          const src = item.src ?? item.href ?? item.attrs?.href;
          if (!src) {
            errors.push(`parts.${slot}[${idx}] 图片部件缺少 src`);
          } else if (baseDir && !src.startsWith('data:') && !src.startsWith('http')) {
            const abs = path.resolve(baseDir, src);
            if (!fs.existsSync(abs)) {
              errors.push(`parts.${slot}[${idx}] 引用的切件文件不存在: ${src}`);
            }
          }
        } else if (!item.attrs || (item.tag !== 'ellipse' && item.tag !== 'circle' && item.tag !== 'rect' && !item.attrs.d)) {
          errors.push(`parts.${slot}[${idx}] 矢量部件缺少有效几何属性`);
        }
      });
    }
  }

  // 6. chains（可选物理挂件链）
  if (pack.chains && typeof pack.chains === 'object') {
    for (const [cid, c] of Object.entries(pack.chains)) {
      if (typeof c.segments !== 'number' || c.segments < 1 || c.segments > 12) {
        errors.push(`chains.${cid}.segments 必须为 1~12 的整数`);
      }
      if (Array.isArray(c.widths) && c.widths.length !== c.segments + 1) {
        errors.push(`chains.${cid}.widths 长度(${c.widths.length})应等于 segments + 1 (${c.segments + 1})`);
      }
      if (Array.isArray(c.restOffsets) && c.restOffsets.length !== c.segments) {
        errors.push(`chains.${cid}.restOffsets 长度(${c.restOffsets.length})应等于 segments (${c.segments})`);
      }
    }
  }

  // 7. expressions（含嘴型存在性检查）
  if (!Array.isArray(pack.expressions) || pack.expressions.length === 0) {
    errors.push('expressions 必须为非空数组');
  } else {
    const seen = new Set();
    let hasNeutral = false;
    pack.expressions.forEach((expr, idx) => {
      if (!expr.name || typeof expr.name !== 'string') {
        errors.push(`expressions[${idx}] 缺少 name`);
      } else {
        if (seen.has(expr.name)) errors.push(`expressions 存在重复名称: ${expr.name}`);
        seen.add(expr.name);
        if (expr.name === 'neutral') hasNeutral = true;
      }
      if (expr.eyeStyle && !VALID_EYE_STYLES.has(expr.eyeStyle)) {
        errors.push(`expressions[${idx}].eyeStyle 非法: ${expr.eyeStyle}`);
      }
      if (expr.mouth && !BUILTIN_MOUTHS.has(expr.mouth) && !customMouthNames.has(expr.mouth)) {
        errors.push(`expressions[${idx}].mouth 引用了未定义的嘴型: ${expr.mouth}`);
      }
    });
    if (!hasNeutral) {
      errors.push('expressions 必须包含基础表情 "neutral"');
    }
  }

  // 8. supportedPoses（可选动作子集校验）
  if (pack.supportedPoses !== undefined) {
    if (!Array.isArray(pack.supportedPoses) || pack.supportedPoses.length === 0) {
      errors.push('supportedPoses 若提供则必须为非空字符串数组');
    } else {
      if (!pack.supportedPoses.includes('stand')) {
        errors.push('supportedPoses 必须包含基础姿态 "stand"');
      }
      for (const p of pack.supportedPoses) {
        if (!BUILTIN_POSES.has(p)) {
          warnings.push(`supportedPoses 包含非内置姿态 "${p}"（需在运行时通过 registerPose 注册）`);
        }
      }
    }
  }

  // 9. skills（可选技能清单强校验：越界直接失败，不静默降级）
  if (pack.skills !== undefined) {
    if (!Array.isArray(pack.skills)) {
      errors.push('skills 若提供则必须为数组');
    } else {
      const supportedSet = Array.isArray(pack.supportedPoses) ? new Set(pack.supportedPoses) : null;
      const skillIds = new Set();
      pack.skills.forEach((sk, idx) => {
        if (!sk || typeof sk !== 'object') {
          errors.push(`skills[${idx}] 必须为对象`);
          return;
        }
        if (!sk.id || typeof sk.id !== 'string') errors.push(`skills[${idx}] 缺少 id`);
        else if (skillIds.has(sk.id)) errors.push(`skills 存在重复 id: ${sk.id}`);
        else skillIds.add(sk.id);

        if (!sk.name || typeof sk.name !== 'object' || !sk.name.en || !sk.name['zh-CN']) {
          errors.push(`skills[${idx}] 缺少完整双语 name ({ en, 'zh-CN' })`);
        }
        if (!sk.line || typeof sk.line !== 'object' || !sk.line.en || !sk.line['zh-CN']) {
          errors.push(`skills[${idx}] 缺少完整双语 line ({ en, 'zh-CN' })`);
        }
        if (!VALID_SKILL_ELEMENTS.has(sk.element)) {
          errors.push(`skills[${idx}].element 越界: ${sk.element}`);
        }
        if (typeof sk.power !== 'number' || sk.power < 0 || sk.power > 1) {
          errors.push(`skills[${idx}].power 必须在 [0, 1] 范围内`);
        }
        if (typeof sk.cooldownMs !== 'number' || sk.cooldownMs < 0) {
          errors.push(`skills[${idx}].cooldownMs 必须为非负数字`);
        }
        if (!sk.pose || typeof sk.pose !== 'string') {
          errors.push(`skills[${idx}] 缺少 pose`);
        } else if (supportedSet && !supportedSet.has(sk.pose)) {
          errors.push(`skills[${idx}].pose "${sk.pose}" 未包含在 supportedPoses 中`);
        }
        if (!sk.particle || typeof sk.particle !== 'object' || !sk.particle.color) {
          errors.push(`skills[${idx}] 缺少合法 particle 描述`);
        }
        if (!Array.isArray(sk.effects) || sk.effects.length < 1 || sk.effects.length > 3) {
          errors.push(`skills[${idx}].effects 必须包含 1–3 个效果原语`);
        } else {
          sk.effects.forEach((ef, eIdx) => {
            if (!ef || !VALID_EFFECT_KINDS.has(ef.kind)) {
              errors.push(`skills[${idx}].effects[${eIdx}].kind 越界: ${ef?.kind}`);
            }
          });
        }
      });
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

function runCliFile(filePath) {
  const absPath = path.resolve(filePath);
  const pack = JSON.parse(fs.readFileSync(absPath, 'utf8'));
  const res = validatePetPack(pack, path.dirname(absPath));
  console.log(`校验目标: ${absPath}`);
  res.warnings.forEach((w) => console.warn(`  [WARN] ${w}`));
  if (!res.valid) {
    res.errors.forEach((e) => console.error(`  [ERR]  ${e}`));
    console.error(`校验失败（共 ${res.errors.length} 处错误）`);
    return false;
  }
  console.log(`校验通过 ✓  (${pack.id} · ${pack.name} · ${pack.expressions.length} 种表情 · ${Object.keys(pack.parts).length} 组部件)`);
  return true;
}

export function runValidateCli(argv = process.argv.slice(2)) {
  const target = argv[0] || '--all';
  if (target === '--all') {
    const petsRoot = path.join(ROOT_DIR, 'pets');
    const files = fs.readdirSync(petsRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => path.join(petsRoot, d.name, 'petpack.json'))
      .filter((p) => fs.existsSync(p));
    let ok = true;
    for (const f of files) {
      if (!runCliFile(f)) ok = false;
    }
    if (!ok) process.exit(1);
  } else if (!runCliFile(target)) {
    process.exit(1);
  }
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isCli) {
  runValidateCli();
}
