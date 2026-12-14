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
  'climb_edge', 'climb_hold', 'climb_crest',
  'cover_eyes',
  'cast_enter', 'cast', 'cast_exit',
]);

const SKILL_ELEMENTS = new Set([
  'fire', 'water', 'electric', 'ice', 'wind', 'shadow', 'light', 'gravity', 'sound', 'data',
]);
const PAGE_INTERACTIONS = new Set([
  'highlight', 'dog-ear', 'stamp', 'pluck-glyph', 'magnify', 'bookmark-tie',
  'tap-ripple', 'underline', 'corner-fold',
]);
const EFFECT_KINDS = new Set([
  'shake', 'grow', 'attract', 'glow', 'freeze', 'pixelate',
  'burst', 'ripple', 'bloom', 'burn', 'shock', 'shadow-stretch', 'sparkle',
]);
const MATERIAL_NAMES = new Set([
  'paper', 'wood', 'stone', 'metal', 'glass', 'water', 'ice', 'plant',
  'cloth', 'plastic', 'rubber', 'data', 'light', 'shadow',
]);
const PLATFORM_KINDS = new Set(['heading', 'image', 'button', 'code', 'quote', 'card', 'table', 'nav']);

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

  // 3b. renderer：'svg'（默认，parts+rig 木偶）或 'pixel'（程序绘制，无 parts/rig）
  if (pack.renderer !== undefined && pack.renderer !== 'svg' && pack.renderer !== 'pixel') {
    errors.push(`renderer 必须为 'svg' 或 'pixel'，当前为 ${JSON.stringify(pack.renderer)}`);
  }
  if (pack.renderer === 'pixel') {
    if (typeof pack.species !== 'string' || !pack.species.trim()) {
      errors.push('pixel 宠物包必须声明 species（如 "chameleon"）');
    }
    const exprNames = Array.isArray(pack.expressions)
      ? pack.expressions.map((e) => e && e.name).filter(Boolean) : [];
    if (!exprNames.length || !exprNames.includes('neutral')) {
      errors.push('pixel 宠物包 expressions 必须为非空数组且包含 "neutral"');
    }
    if (new Set(exprNames).size !== exprNames.length) {
      errors.push('expressions 存在重复名称');
    }
    const poses = Array.isArray(pack.supportedPoses) ? pack.supportedPoses : [];
    if (!poses.includes('stand')) {
      errors.push('pixel 宠物包 supportedPoses 必须包含 "stand"');
    }
    if (!Array.isArray(pack.skills) || pack.skills.length === 0) {
      errors.push('pixel 宠物包 skills 必须为非空数组');
    } else {
      const seen = new Set();
      pack.skills.forEach((skill, idx) => {
        const at = `skills[${idx}]`;
        if (!skill || typeof skill.id !== 'string' || !/^[a-z0-9_-]+$/.test(skill.id)) {
          errors.push(`${at}.id 必须为小写字母/数字/下划线/短横线`);
        } else if (seen.has(skill.id)) errors.push(`skills 存在重复 id: ${skill.id}`);
        else seen.add(skill.id);
        if (typeof skill.verb !== 'string' || !/^[a-z0-9_-]+$/.test(skill.verb)) {
          errors.push(`${at}.verb 必须为像素渲染器技能动词（小写字母/数字/下划线/短横线）`);
        }
        for (const field of ['name', 'line', ...(skill.description !== undefined ? ['description'] : [])]) {
          const bag = skill[field];
          if (!bag || typeof bag.en !== 'string' || !bag.en.trim()
            || typeof bag['zh-CN'] !== 'string' || !bag['zh-CN'].trim()) {
            errors.push(`${at}.${field} 必须包含双语 { en, 'zh-CN' } 非空字符串`);
          }
        }
        if (typeof skill.power !== 'number' || skill.power < 0 || skill.power > 1) {
          errors.push(`${at}.power 必须为 [0, 1] 数字`);
        }
        if (typeof skill.cooldownMs !== 'number' || skill.cooldownMs < 0) {
          errors.push(`${at}.cooldownMs 必须为非负数字`);
        }
        if (typeof skill.pose !== 'string' || (poses.length && !poses.includes(skill.pose))) {
          errors.push(`${at}.pose 必须在 supportedPoses 内`);
        }
      });
    }
    return { valid: errors.length === 0, errors, warnings };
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

  // 9. skills（可选技能集；越界即校验失败，不静默降级）
  if (pack.materialBias !== undefined) {
    if (!pack.materialBias || typeof pack.materialBias !== 'object' || Array.isArray(pack.materialBias)) {
      errors.push('materialBias 必须为 { material: multiplier } 对象');
    } else {
      for (const [m, v] of Object.entries(pack.materialBias)) {
        if (!MATERIAL_NAMES.has(m)) errors.push(`materialBias 包含未知材质 "${m}"`);
        if (typeof v !== 'number' || !(v > 0) || v > 4) errors.push(`materialBias.${m} 必须为 (0, 4] 的乘数`);
      }
    }
  }
  if (pack.skills !== undefined) {
    if (!Array.isArray(pack.skills) || pack.skills.length === 0) {
      errors.push('skills 若提供则必须为非空数组（不声明则使用引擎通用技能池）');
    } else {
      const seenSkillIds = new Set();
      const supported = Array.isArray(pack.supportedPoses) ? new Set(pack.supportedPoses) : null;
      pack.skills.forEach((skill, idx) => {
        const at = `skills[${idx}]`;
        if (!skill || typeof skill !== 'object') {
          errors.push(`${at} 必须为对象`);
          return;
        }
        if (typeof skill.id !== 'string' || !/^[a-z0-9_-]+$/.test(skill.id)) {
          errors.push(`${at}.id 必须为小写字母/数字/下划线/短横线`);
        } else if (seenSkillIds.has(skill.id)) {
          errors.push(`skills 存在重复 id: ${skill.id}`);
        } else {
          seenSkillIds.add(skill.id);
        }
        for (const field of ['name', 'line',
          ...(skill.description !== undefined ? ['description'] : []),
          ...(skill.mark !== undefined ? ['mark'] : [])]) {
          const bag = skill[field];
          if (!bag || typeof bag.en !== 'string' || !bag.en.trim()
            || typeof bag['zh-CN'] !== 'string' || !bag['zh-CN'].trim()) {
            errors.push(`${at}.${field} 必须包含双语 { en, 'zh-CN' } 非空字符串`);
          }
        }
        const hasInteraction = skill.interaction !== undefined;
        if (hasInteraction && !PAGE_INTERACTIONS.has(skill.interaction)) {
          errors.push(`${at}.interaction 必须为页面互动之一（highlight/dog-ear/stamp/pluck-glyph/magnify/bookmark-tie/tap-ripple/underline/corner-fold），当前为 ${JSON.stringify(skill.interaction)}`);
        }
        if (skill.element !== undefined && !SKILL_ELEMENTS.has(skill.element)) {
          errors.push(`${at}.element 必须为 10 系之一，当前为 ${JSON.stringify(skill.element)}`);
        } else if (skill.element === undefined && !hasInteraction) {
          errors.push(`${at} 必须声明 interaction（页面互动）或 element（旧式元素技能）之一`);
        }
        if (skill.effects === undefined && hasInteraction) {
          // 页面互动技能不需要效果原语：后果由 interaction 本身定义
        } else if (!Array.isArray(skill.effects) || skill.effects.length < 1 || skill.effects.length > 3) {
          errors.push(`${at}.effects 必须为 1–3 个效果原语（声明 interaction 时可省略）`);
        } else {
          skill.effects.forEach((fx, fi) => {
            if (!fx || !EFFECT_KINDS.has(fx.kind)) {
              errors.push(`${at}.effects[${fi}].kind 必须为 13 种原语之一，当前为 ${JSON.stringify(fx && fx.kind)}`);
            }
            if (fx && fx.power !== undefined && (typeof fx.power !== 'number' || fx.power < 0 || fx.power > 2)) {
              errors.push(`${at}.effects[${fi}].power 必须为 [0, 2] 数字`);
            }
            if (fx && fx.durationMs !== undefined && (typeof fx.durationMs !== 'number' || fx.durationMs < 0 || fx.durationMs > 5000)) {
              errors.push(`${at}.effects[${fi}].durationMs 必须为 [0, 5000] 数字`);
            }
            if (fx && fx.delayMs !== undefined && (typeof fx.delayMs !== 'number' || fx.delayMs < 0 || fx.delayMs > 3000)) {
              errors.push(`${at}.effects[${fi}].delayMs 必须为 [0, 3000] 数字`);
            }
          });
        }
        if (typeof skill.power !== 'number' || skill.power < 0 || skill.power > 1) {
          errors.push(`${at}.power 必须为 [0, 1] 数字`);
        }
        if (typeof skill.cooldownMs !== 'number' || skill.cooldownMs < 0) {
          errors.push(`${at}.cooldownMs 必须为非负数字`);
        }
        if (typeof skill.pose !== 'string' || !skill.pose) {
          errors.push(`${at}.pose 必须为非空字符串`);
        } else if (supported && !supported.has(skill.pose)) {
          errors.push(`${at}.pose "${skill.pose}" 不在 supportedPoses 内`);
        }
        if (skill.weight !== undefined && (typeof skill.weight !== 'number' || skill.weight <= 0)) {
          errors.push(`${at}.weight 必须为正数`);
        }
        if (skill.castPose !== undefined) {
          const CAST_VARIANTS = new Set(['spin', 'reach', 'sweep', 'fling', 'magnet', 'hop', 'tap', 'orbit', 'breeze']);
          const cp = skill.castPose;
          if (!cp || typeof cp !== 'object' || !CAST_VARIANTS.has(cp.variant)) {
            errors.push(`${at}.castPose.variant 必须为 spin/reach/sweep/fling/magnet/hop/tap/orbit/breeze 之一`);
          } else {
            if (cp.amplitude !== undefined && (typeof cp.amplitude !== 'number' || cp.amplitude < 0 || cp.amplitude > 1.5)) {
              errors.push(`${at}.castPose.amplitude 必须为 [0, 1.5] 数字`);
            }
            if (cp.wind !== undefined && (typeof cp.wind !== 'number' || cp.wind < -2 || cp.wind > 2)) {
              errors.push(`${at}.castPose.wind 必须为 [-2, 2] 数字`);
            }
          }
        }
        if (skill.particle !== undefined || !hasInteraction) {
          if (!skill.particle || typeof skill.particle.color !== 'string'
            || typeof skill.particle.shape !== 'string'
            || typeof skill.particle.count !== 'number' || skill.particle.count < 1 || skill.particle.count > 24) {
            errors.push(`${at}.particle 必须包含 { color, shape, count(1–24) }（声明 interaction 时可省略）`);
          }
        }
        const pref = skill.targetPreference;
        if (pref !== undefined) {
          if (!pref || typeof pref !== 'object') {
            errors.push(`${at}.targetPreference 必须为对象`);
          } else {
            if (pref.materials !== undefined
              && (!Array.isArray(pref.materials) || pref.materials.some((m) => !MATERIAL_NAMES.has(m)))) {
              errors.push(`${at}.targetPreference.materials 包含未知材质`);
            }
            if (pref.platformKinds !== undefined
              && (!Array.isArray(pref.platformKinds) || pref.platformKinds.some((k) => !PLATFORM_KINDS.has(k)))) {
              errors.push(`${at}.targetPreference.platformKinds 包含未知平台类型`);
            }
          }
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
  console.log(pack.renderer === 'pixel'
      ? `校验通过 ✓  (${pack.id} · ${pack.name} · pixel · ${pack.expressions.length} 种表情 · ${pack.skills.length} 个技能)`
      : `校验通过 ✓  (${pack.id} · ${pack.name} · ${pack.expressions.length} 种表情 · ${Object.keys(pack.parts).length} 组部件)`);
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
