/**
 * formatVersion 2 宠物包校验（通用 2D 骨骼内核，规格见 docs/PET_PACK_SPEC.md）
 * 只校验数据自洽与行为契约，不对骨骼结构做任何假设。
 */
import fs from 'node:fs';
import path from 'node:path';
import { ART_TAGS } from '../../packages/rig/src/renderer-svg.js';
import { parseSkinPath } from '../../packages/rig/src/skin.js';
import { EASE_NAMES } from '../../packages/rig/src/animation.js';
import { ACTION_FALLBACKS, REQUIRED_ACTIONS, CONTRACT_EXPRESSIONS } from '../../packages/rig/src/pet.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const NAME_RE = /^[A-Za-z0-9_.-]+$/;

export function validateRigPack(pack, baseDir = null) {
  const errors = [];
  const warnings = [];
  const err = (m) => errors.push(m);
  const warn = (m) => warnings.push(m);

  if (pack.formatVersion !== 2) err(`formatVersion 必须为 2，当前为 ${JSON.stringify(pack.formatVersion)}`);
  if (typeof pack.id !== 'string' || !/^[a-z0-9_-]+$/.test(pack.id)) err(`id 必须为小写字母/数字/下划线/短横线，当前为 ${JSON.stringify(pack.id)}`);
  const nm = pack.name;
  if (!(typeof nm === 'string' && nm.trim()) && !(isObj(nm) && typeof nm.en === 'string' && typeof nm['zh-CN'] === 'string')) {
    err('name 必须为非空字符串，或 { en, "zh-CN" } 双语对象');
  }

  const c = pack.canvas;
  if (!isObj(c) || !['width', 'height', 'originX', 'originY'].every((k) => isNum(c[k])) || c.width <= 0 || c.height <= 0) {
    err('canvas 必须包含正数 width / height 与数字 originX / originY');
  }
  if (pack.facing !== undefined && pack.facing !== 1 && pack.facing !== -1) err('facing 只能是 1（美术朝右）或 -1（美术朝左）');

  const palette = isObj(pack.palette) ? pack.palette : {};
  if (pack.palette !== undefined && !isObj(pack.palette)) err('palette 必须为对象');
  for (const [k, v] of Object.entries(palette)) if (typeof v !== 'string') err(`palette.${k} 必须为字符串颜色`);

  // ---------------------------------------------------------- skeleton
  const bones = new Map();
  const list = pack.skeleton?.bones;
  if (!Array.isArray(list) || list.length === 0) {
    err('skeleton.bones 必须为非空数组');
  } else {
    list.forEach((b, i) => {
      const where = `skeleton.bones[${i}]`;
      if (!isObj(b) || typeof b.name !== 'string' || !NAME_RE.test(b.name)) return err(`${where}.name 无效`);
      if (bones.has(b.name)) err(`骨骼重名: ${b.name}`);
      if (b.parent != null && !bones.has(b.parent)) err(`${where} (${b.name}) 的 parent "${b.parent}" 不存在或未排在它之前`);
      if (i > 0 && b.parent == null) warn(`${where} (${b.name}) 没有 parent，将成为第二个根骨骼`);
      for (const k of ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'length']) {
        if (b[k] !== undefined && !isNum(b[k])) err(`${where}.${k} 必须为数字`);
      }
      if (b.length !== undefined && b.length < 0) err(`${where}.length 不能为负`);
      bones.set(b.name, b);
    });
  }

  // ---------------------------------------------------------- slots & art
  const slots = new Map();
  if (!Array.isArray(pack.slots) || pack.slots.length === 0) {
    err('slots 必须为非空数组（顺序即默认绘制顺序，从后到前）');
  } else {
    pack.slots.forEach((s, i) => {
      if (!isObj(s) || typeof s.name !== 'string' || !NAME_RE.test(s.name)) return err(`slots[${i}].name 无效`);
      if (slots.has(s.name)) err(`插槽重名: ${s.name}`);
      if (!bones.has(s.bone)) err(`slots[${i}] (${s.name}) 的 bone "${s.bone}" 不存在`);
      slots.set(s.name, s);
    });
  }

  const checkArt = (el, where, depth = 0) => {
    if (!isObj(el)) return err(`${where} 必须为 { tag, attrs } 对象`);
    if (!ART_TAGS.has(el.tag)) return err(`${where}.tag "${el.tag}" 不在允许列表 (${[...ART_TAGS].join(', ')})`);
    if (el.attrs !== undefined && !isObj(el.attrs)) err(`${where}.attrs 必须为对象`);
    for (const [k, v] of Object.entries(el.attrs || {})) {
      if (/^on/i.test(k)) err(`${where}.attrs.${k}: 不允许事件属性`);
      if (typeof v === 'string' && v[0] === '$' && !(v.slice(1) in palette)) warn(`${where}.attrs.${k} 引用了未定义的调色板颜色 ${v}`);
      if (k === 'href' && typeof v === 'string' && /^\s*javascript:/i.test(v)) err(`${where}.attrs.href 不允许 javascript:`);
      if (k === 'href' && typeof v === 'string' && baseDir && !/^(data:|https?:)/.test(v) && !fs.existsSync(path.resolve(baseDir, v))) {
        err(`${where} 引用的图片不存在: ${v}`);
      }
    }
    if (depth > 8) return err(`${where} 嵌套过深`);
    (el.children || []).forEach((ch, k) => checkArt(ch, `${where}.children[${k}]`, depth + 1));
  };
  (pack.defs || []).forEach((d, i) => checkArt(d, `defs[${i}]`));

  const attNames = new Map();
  const atts = isObj(pack.attachments) ? pack.attachments : {};
  if (!isObj(pack.attachments)) err('attachments 必须为 { <插槽>: { <附件名>: 附件 } }');
  for (const [slotName, group] of Object.entries(atts)) {
    if (!slots.has(slotName)) { err(`attachments.${slotName}: 没有同名插槽`); continue; }
    if (!isObj(group)) { err(`attachments.${slotName} 必须为对象`); continue; }
    attNames.set(slotName, new Set(Object.keys(group)));
    for (const [an, att] of Object.entries(group)) {
      const where = `attachments.${slotName}.${an}`;
      if (!isObj(att) || !Array.isArray(att.parts) || att.parts.length === 0) { err(`${where}.parts 必须为非空数组`); continue; }
      if (att.skin !== undefined) {
        if (!Array.isArray(att.skin) || att.skin.length === 0) err(`${where}.skin 必须为骨骼名数组`);
        else for (const bn of att.skin) if (!bones.has(bn)) err(`${where}.skin 引用了不存在的骨骼 "${bn}"`);
        att.parts.forEach((p, k) => {
          const d = p?.attrs?.d;
          if (typeof d !== 'string') return err(`${where}.parts[${k}].attrs.d 缺失（蒙皮附件只能是路径）`);
          let cmds;
          try { cmds = parseSkinPath(d); } catch (e) { return err(`${where}.parts[${k}]: ${e.message}`); }
          const n = cmds.reduce((s, x) => s + x.p.length, 0);
          if (p.weights !== undefined) {
            if (!Array.isArray(p.weights) || p.weights.length !== n) err(`${where}.parts[${k}].weights 数量应等于路径点数 ${n}`);
            else p.weights.forEach((w, j) => {
              if (!Array.isArray(w) || w.length < 2 || w.length % 2) return err(`${where}.parts[${k}].weights[${j}] 应为 [骨骼, 权重, ...]`);
              for (let q = 0; q < w.length; q += 2) {
                if (!att.skin.includes(w[q])) err(`${where}.parts[${k}].weights[${j}] 引用了 skin 之外的骨骼 "${w[q]}"`);
                if (!isNum(w[q + 1]) || w[q + 1] < 0) err(`${where}.parts[${k}].weights[${j}] 权重必须为非负数`);
              }
            });
          }
        });
      } else {
        att.parts.forEach((p, k) => checkArt(p, `${where}.parts[${k}]`));
      }
    }
  }
  for (const [name, s] of slots) {
    if (s.attachment != null && !attNames.get(name)?.has(s.attachment)) err(`slots.${name} 的默认附件 "${s.attachment}" 未定义`);
  }

  // ---------------------------------------------------------- animations
  const anims = isObj(pack.animations) ? pack.animations : {};
  if (!isObj(pack.animations) || !Object.keys(anims).length) err('animations 必须为非空对象');
  const easeOk = (e) => e === undefined || EASE_NAMES.includes(e) || (Array.isArray(e) && e.length === 4 && e.every(isNum));
  const checkKeys = (keys, width, where, dur) => {
    if (!Array.isArray(keys) || !keys.length) return err(`${where} 必须为非空关键帧数组`);
    let lastT = -Infinity;
    keys.forEach((k, i) => {
      if (!Array.isArray(k) || !isNum(k[0])) return err(`${where}[${i}] 应为 [t, ...]`);
      if (k[0] < lastT) err(`${where}[${i}] 时间未按升序排列`);
      if (k[0] < 0 || k[0] > dur + 1e-9) err(`${where}[${i}] 时间 ${k[0]} 超出 0..${dur}`);
      lastT = k[0];
      if (width != null) {
        for (let j = 1; j <= width; j++) if (!isNum(k[j])) err(`${where}[${i}] 第 ${j} 个值必须为数字`);
        if (!easeOk(k[width + 1])) err(`${where}[${i}] 缓动 ${JSON.stringify(k[width + 1])} 无效（${EASE_NAMES.join('/')} 或 [x1,y1,x2,y2]）`);
      }
    });
  };
  for (const [an, a] of Object.entries(anims)) {
    const where = `animations.${an}`;
    if (!isObj(a)) { err(`${where} 必须为对象`); continue; }
    if (!isNum(a.duration) || a.duration <= 0) err(`${where}.duration 必须为正数（秒）`);
    const dur = isNum(a.duration) ? a.duration : 0;
    for (const [bn, tl] of Object.entries(a.bones || {})) {
      if (!bones.has(bn)) { err(`${where}.bones.${bn}: 骨骼不存在`); continue; }
      if (tl.rotate) checkKeys(tl.rotate, 1, `${where}.bones.${bn}.rotate`, dur);
      if (tl.translate) checkKeys(tl.translate, 2, `${where}.bones.${bn}.translate`, dur);
      if (tl.scale) checkKeys(tl.scale, 2, `${where}.bones.${bn}.scale`, dur);
      for (const k of Object.keys(tl)) if (!['rotate', 'translate', 'scale'].includes(k)) err(`${where}.bones.${bn}.${k}: 未知时间轴`);
    }
    for (const [sn, tl] of Object.entries(a.slots || {})) {
      if (!slots.has(sn)) { err(`${where}.slots.${sn}: 插槽不存在`); continue; }
      if (tl.attachment) {
        checkKeys(tl.attachment, null, `${where}.slots.${sn}.attachment`, dur);
        for (const k of tl.attachment) if (k[1] !== null && !attNames.get(sn)?.has(k[1])) err(`${where}.slots.${sn}: 附件 "${k[1]}" 未定义`);
      }
      if (tl.alpha) checkKeys(tl.alpha, 1, `${where}.slots.${sn}.alpha`, dur);
    }
    if (a.order) {
      checkKeys(a.order, null, `${where}.order`, dur);
      for (const k of a.order) {
        const names = k[1];
        if (!Array.isArray(names)) { err(`${where}.order: 每个关键帧应为 [t, [插槽...]]`); continue; }
        const set = new Set(names);
        if (set.size !== names.length) err(`${where}.order: 插槽重复`);
        for (const n of names) if (!slots.has(n)) err(`${where}.order: 插槽 "${n}" 不存在`);
        if (names.length !== slots.size) err(`${where}.order: 必须完整列出全部 ${slots.size} 个插槽`);
      }
    }
    if (a.events) checkKeys(a.events, null, `${where}.events`, dur);
    const ikNames = new Set((pack.constraints?.ik || []).map((k) => k.name));
    for (const [n, keys] of Object.entries(a.ik || {})) {
      if (!ikNames.has(n)) err(`${where}.ik.${n}: IK 约束不存在`);
      checkKeys(keys, null, `${where}.ik.${n}`, dur);
      for (const k of keys || []) {
        if (!isNum(k[1]) || k[1] < 0 || k[1] > 1) err(`${where}.ik.${n}: mix 必须在 0..1`);
        if (k[2] !== 1 && k[2] !== -1) err(`${where}.ik.${n}: bend 只能是 1 或 -1`);
      }
    }
  }
  const animOk = (n, where) => {
    if (typeof n !== 'string' || !anims[n]) err(`${where} 引用了不存在的动画 "${n}"`);
  };

  // ---------------------------------------------------------- constraints
  for (const [i, k] of (pack.constraints?.ik || []).entries()) {
    const where = `constraints.ik[${i}]`;
    if (!Array.isArray(k.bones) || k.bones.length !== 2) { err(`${where}.bones 必须为 [父骨骼, 子骨骼]`); continue; }
    const [a, b] = k.bones;
    if (!bones.has(a) || !bones.has(b)) err(`${where}.bones 引用了不存在的骨骼`);
    else if (bones.get(b).parent !== a) err(`${where}: "${b}" 必须是 "${a}" 的直接子骨骼`);
    if (bones.has(b) && !(bones.get(b).length > 0)) err(`${where}: 子骨骼 "${b}" 需要正的 length`);
    if (!bones.has(k.target)) err(`${where}.target "${k.target}" 不存在`);
    if (k.bend !== undefined && k.bend !== 1 && k.bend !== -1) err(`${where}.bend 只能是 1 或 -1`);
  }
  for (const [i, p] of (pack.constraints?.physics || []).entries()) {
    const where = `constraints.physics[${i}]`;
    if (!Array.isArray(p.bones) || !p.bones.length) { err(`${where}.bones 必须为非空骨骼链`); continue; }
    p.bones.forEach((bn, j) => {
      if (!bones.has(bn)) return err(`${where}.bones 引用了不存在的骨骼 "${bn}"`);
      if (!(bones.get(bn).length > 0)) err(`${where}: 骨骼 "${bn}" 需要正的 length`);
      if (j > 0 && bones.get(bn).parent !== p.bones[j - 1]) err(`${where}: "${bn}" 必须是 "${p.bones[j - 1]}" 的直接子骨骼`);
    });
    for (const k of ['gravity', 'damping', 'stiffness', 'inertia', 'wind', 'limit']) if (p[k] !== undefined && !isNum(p[k])) err(`${where}.${k} 必须为数字`);
    if (p.damping !== undefined && (p.damping <= 0 || p.damping > 1)) err(`${where}.damping 必须在 (0, 1]`);
  }
  for (const [i, l] of (pack.look || []).entries()) {
    if (!bones.has(l.bone)) err(`look[${i}].bone "${l.bone}" 不存在`);
  }

  // ---------------------------------------------------------- behaviour contract
  const actions = isObj(pack.actions) ? pack.actions : {};
  if (!isObj(pack.actions)) err('actions 必须为对象');
  for (const req of REQUIRED_ACTIONS) if (!actions[req]) err(`缺少契约必需动作 "${req}"`);
  for (const [name, def] of Object.entries(actions)) {
    const where = `actions.${name}`;
    if (!(name in ACTION_FALLBACKS)) warn(`${where}: 不在行为契约内，页面运行时不会请求它`);
    if (!isObj(def)) { err(`${where} 必须为对象`); continue; }
    if (name === 'stand') {
      animOk(def.idle, `${where}.idle`);
      for (const k of ['walk', 'run']) {
        if (!def[k]) { if (k === 'walk') err(`${where}.walk 缺失：宠物必须会走`); continue; }
        animOk(def[k].anim, `${where}.${k}.anim`);
        if (!isNum(def[k].from) || def[k].from < 0 || def[k].from > 100) err(`${where}.${k}.from 必须为 0..100`);
      }
    } else {
      animOk(def.anim, `${where}.anim`);
    }
    if (def.enter !== undefined) animOk(def.enter, `${where}.enter`);
    if (def.exit !== undefined) animOk(def.exit, `${where}.exit`);
    if (def.then !== undefined && !actions[def.then] && !(def.then in ACTION_FALLBACKS)) err(`${where}.then "${def.then}" 不是动作`);
    if (def.face !== undefined && def.face !== 'action') err(`${where}.face 只能是 "action"`);
    if (def.look !== undefined && def.look !== false && !(Array.isArray(def.look) && def.look.length === 2 && def.look.every(isNum))) {
      err(`${where}.look 只能是 false 或 [x, y]`);
    }
  }

  const exprs = isObj(pack.expressions) ? pack.expressions : {};
  if (!exprs.neutral) err('expressions 必须包含 "neutral"');
  for (const [name, def] of Object.entries(exprs)) {
    if (!CONTRACT_EXPRESSIONS.includes(name)) warn(`expressions.${name}: 不在契约表情内，页面运行时不会请求它`);
    animOk(typeof def === 'string' ? def : def?.anim, `expressions.${name}`);
  }
  if (pack.blink !== undefined) animOk(pack.blink, 'blink');
  else warn('没有 blink 动画，宠物不会眨眼');
  if (pack.turn !== undefined) animOk(pack.turn, 'turn');
  for (const [k, v] of Object.entries(pack.reactions || {})) animOk(v, `reactions.${k}`);

  return { valid: errors.length === 0, errors, warnings };
}
