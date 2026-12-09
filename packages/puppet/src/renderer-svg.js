/**
 * 通用木偶引擎 - 高清 SVG 矢量渲染器
 * - 支持纸张渐变质感、柔光腮红、深邃渐变高光瞳孔、金属回形针高光、顺滑曲线双面丝带
 * - 精准分层遮挡：待机时双臂永远在身体下层无穿帮，2.5D 侧身走路时近侧臂平滑切至前景
 * - 支持矢量部件 + 透明切件贴图混合渲染
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, attrs = {}, parent = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) {
      node.setAttribute(k, String(v));
    }
  }
  if (parent) parent.appendChild(node);
  return node;
}

/**
 * 使用 Catmull-Rom 转三次贝塞尔算法生成极其顺滑、无折角的手绘感燕尾丝带
 */
function buildSmoothCurve(pts) {
  if (pts.length < 2) return '';
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function buildRibbonPath(points, widths) {
  if (!points || points.length < 2) return { body: '', shade: '', highlight: '' };
  const n = points.length;
  const leftEdge = [];
  const rightEdge = [];

  for (let i = 0; i < n; i++) {
    const p = points[i];
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(n - 1, i + 1)];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    const nx = -ty;
    const ny = tx;
    const w = (widths?.[i] ?? 14) * 0.5;
    leftEdge.push({ x: p.x + nx * w, y: p.y + ny * w });
    rightEdge.push({ x: p.x - nx * w, y: p.y - ny * w });
  }

  // 燕尾尖端与深凹口
  const last = points[n - 1];
  const prevLast = points[n - 2];
  let endTx = last.x - prevLast.x;
  let endTy = last.y - prevLast.y;
  const endLen = Math.hypot(endTx, endTy) || 1;
  endTx /= endLen;
  endTy /= endLen;

  const notch = {
    x: last.x - endTx * 9.5 + endTy * 1.5,
    y: last.y - endTy * 9.5 - endTx * 1.5,
  };
  const tipL = {
    x: leftEdge[n - 1].x + endTx * 7.5,
    y: leftEdge[n - 1].y + endTy * 7.5,
  };
  const tipR = {
    x: rightEdge[n - 1].x + endTx * 2.5,
    y: rightEdge[n - 1].y + endTy * 2.5,
  };

  // 左边缘平滑 Catmull-Rom 曲线
  const leftCurvePts = [...leftEdge.slice(0, -1), tipL];
  const rightCurvePts = [tipR, ...rightEdge.slice(0, -1).reverse()];

  let body = buildSmoothCurve(leftCurvePts);
  body += ` L ${notch.x.toFixed(1)} ${notch.y.toFixed(1)}`;
  body += ` L ${tipR.x.toFixed(1)} ${tipR.y.toFixed(1)}`;
  // 拼接右边缘反向曲线（去掉开头 M）
  const rightCurve = buildSmoothCurve(rightCurvePts).replace(/^M\s+[-.\d]+\s+[-.\d]+/, '');
  body += rightCurve + ' Z';

  // 暗面丝带折影（略微避开末端燕尾缺口，过渡更干净）
  const shadePts = points.slice(0, -1).map((p, i) => ({
    x: p.x * 0.45 + rightEdge[i].x * 0.55,
    y: p.y * 0.45 + rightEdge[i].y * 0.55,
  }));
  // 亮面高光丝带（沿左侧自然受光带）
  const hiPts = points.slice(0, -1).map((p, i) => ({
    x: p.x * 0.52 + leftEdge[i].x * 0.48,
    y: p.y * 0.52 + leftEdge[i].y * 0.48,
  }));

  return {
    body,
    shade: buildSmoothCurve(shadePts),
    highlight: buildSmoothCurve(hiPts),
  };
}

export class SvgPuppetRenderer {
  constructor() {
    this.container = null;
    this.petPack = null;
    this.svg = null;
    this.nodes = {};
    this._nearArmInFront = false;
    this._uid = Math.random().toString(36).slice(2, 7);
  }

  mount(container, petPack) {
    this.destroy();
    this.container = container;
    this.petPack = petPack;
    this._nearArmInFront = false;

    const vb = petPack.viewBox ?? { width: 260, height: 260, originX: 130, originY: 224 };
    const palette = petPack.palette;
    const rig = petPack.rig;
    const parts = petPack.parts;

    this.svg = el('svg', {
      viewBox: `0 0 ${vb.width} ${vb.height}`,
      width: '100%',
      height: '100%',
      style: 'overflow: visible; user-select: none; display: block;',
    });

    // 定义全局渐变与柔光（提升纸张、丝带、瞳孔、腮红质感）
    this._buildDefs(palette);

    const stage = el('g', { transform: `translate(${vb.originX}, ${vb.originY})` }, this.svg);

    // 1. 地面柔和阴影
    this.nodes.shadow = el(
      'ellipse',
      {
        cx: 0,
        cy: 3,
        rx: 42,
        ry: 9.5,
        fill: `url(#shadow-grad-${this._uid})`,
        opacity: 0.24,
      },
      stage
    );

    // 2. 根节点
    this.nodes.root = el('g', {}, stage);

    // 3. 物理链背景层（丝带主飘带，在身体后方）
    this.nodes.chainsBack = el('g', {}, this.nodes.root);
    this.nodes.chainPaths = {};
    if (petPack.chains) {
      for (const [chainId, cfg] of Object.entries(petPack.chains)) {
        const g = el('g', {}, this.nodes.chainsBack);
        const bodyPath = el(
          'path',
          {
            fill: `url(#ribbon-grad-${this._uid})`,
            stroke: palette.stroke,
            'stroke-width': palette.strokeWidth,
            'stroke-linejoin': 'round',
            'stroke-linecap': 'round',
          },
          g
        );
        const shadePath = el(
          'path',
          {
            fill: 'none',
            stroke: cfg.shade ?? palette.accentDark,
            'stroke-width': 3.2,
            'stroke-linecap': 'round',
            opacity: 0.36,
          },
          g
        );
        const hiPath = el(
          'path',
          {
            fill: 'none',
            stroke: '#FFA796',
            'stroke-width': 2.0,
            'stroke-linecap': 'round',
            opacity: 0.42,
          },
          g
        );
        this.nodes.chainPaths[chainId] = { bodyPath, shadePath, hiPath, config: cfg };
      }
    }

    // 4. 下半身骨（负责腿部、后景手臂、以及下半身纸面）
    this.nodes.bodyLower = el('g', {}, this.nodes.root);

    // 双腿（位于下半身纸片之后）
    this.nodes.legL = el('g', {}, this.nodes.bodyLower);
    this._appendPart(this.nodes.legL, parts.legL, palette);

    this.nodes.legR = el('g', {}, this.nodes.bodyLower);
    this._appendPart(this.nodes.legR, parts.legR, palette);

    // 后景上半身代理容器（同步 bodyUpper 变换，但渲染在 bodyLower 之后！彻底杜绝手臂压住下半身轮廓的穿帮！）
    this.nodes.bodyUpperBack = el('g', {}, this.nodes.bodyLower);

    // 回形针背面段（夹在纸后）
    this.nodes.clipBack = el('g', {}, this.nodes.bodyUpperBack);
    this._appendPart(this.nodes.clipBack, parts.clipBack, palette);

    // 后景手臂槽（待机时双臂都在此处，干净贴合在身体边缘后方）
    this.nodes.armBackSlot = el('g', {}, this.nodes.bodyUpperBack);
    this.nodes.armL = el('g', {}, this.nodes.armBackSlot);
    this._appendPart(this.nodes.armL, parts.armL, palette);
    this.nodes.armR = el('g', {}, this.nodes.armBackSlot);
    this._appendPart(this.nodes.armR, parts.armR, palette);

    // 身体下段视觉（在腿与后景手臂前面）
    this.nodes.bodyLowerVisual = el('g', {}, this.nodes.bodyLower);
    this._appendPart(this.nodes.bodyLowerVisual, parts.bodyLower, palette);

    // 5. 上半身骨（前景主体）
    this.nodes.bodyUpper = el('g', {}, this.nodes.bodyLower);
    this.nodes.bodyUpperVisual = el('g', {}, this.nodes.bodyUpper);
    this._appendPart(this.nodes.bodyUpperVisual, parts.bodyUpper, palette);

    // 丝带绳结
    if (parts.ribbonKnot) {
      this.nodes.ribbonKnot = el('g', {}, this.nodes.bodyUpper);
      this._appendPart(this.nodes.ribbonKnot, parts.ribbonKnot, palette);
    }

    // 回形针前景段（压在书签正面）
    this.nodes.clipFront = el('g', {}, this.nodes.bodyUpper);
    this._appendPart(this.nodes.clipFront, parts.clipFront, palette);

    // 6. 脸部骨
    this.nodes.face = el('g', {}, this.nodes.bodyUpper);
    this._buildFace(this.nodes.face, rig, palette, parts);

    // 前景手臂槽（仅在 2.5D 侧身走路时，近侧手臂平滑切入此处）
    this.nodes.armFrontSlot = el('g', {}, this.nodes.bodyUpper);

    // 7. 骨骼/枢轴/部件调试叠加层（默认隐藏，按宠物 viewBox 动态计算边界）
    this.nodes.debugLayer = el('g', { display: 'none', 'pointer-events': 'none' }, this.nodes.root);
    this._buildDebugLayer(this.nodes.debugLayer, vb);

    container.innerHTML = '';
    container.appendChild(this.svg);
  }

  _buildDebugLayer(layer, vb) {
    const bw = Math.round((vb?.width ?? 240) * 0.44);
    const bh = Math.round((vb?.height ?? 240) * 0.72);
    this.nodes.dbgBox = el('rect', {
      x: -bw / 2, y: -bh, width: bw, height: bh,
      fill: 'none', stroke: '#00a8e8', 'stroke-width': 1.2, 'stroke-dasharray': '4 3', opacity: 0.75,
    }, layer);
    this.nodes.dbgBones = el('path', {
      d: '', fill: 'none', stroke: '#00a8e8', 'stroke-width': 2.0, opacity: 0.9,
    }, layer);
    this.nodes.dbgChainLine = el('path', {
      d: '', fill: 'none', stroke: '#ff6b00', 'stroke-width': 2.0, 'stroke-dasharray': '3 2',
    }, layer);
    this.nodes.dbgDots = el('g', {}, layer);
  }

  _buildDefs(palette) {
    const defs = el('defs', {}, this.svg);
    const id = this._uid;

    // 暖色绵纸渐变（左上受光更亮，右下温润柔和）
    const paperGrad = el('linearGradient', { id: `paper-grad-${id}`, x1: '0%', y1: '0%', x2: '100%', y2: '100%' }, defs);
    el('stop', { offset: '0%', 'stop-color': '#FFFBF7' }, paperGrad);
    el('stop', { offset: '60%', 'stop-color': palette.body }, paperGrad);
    el('stop', { offset: '100%', 'stop-color': '#F9E6D8' }, paperGrad);

    // 折痕下方柔影渐变
    const foldGrad = el('linearGradient', { id: `fold-grad-${id}`, x1: '0%', y1: '0%', x2: '0%', y2: '100%' }, defs);
    el('stop', { offset: '0%', 'stop-color': '#DFC4B2', 'stop-opacity': '0.52' }, foldGrad);
    el('stop', { offset: '100%', 'stop-color': '#DFC4B2', 'stop-opacity': '0' }, foldGrad);

    // 珊瑚丝带立体渐变
    const ribGrad = el('linearGradient', { id: `ribbon-grad-${id}`, x1: '0%', y1: '0%', x2: '100%', y2: '100%' }, defs);
    el('stop', { offset: '0%', 'stop-color': '#F47C68' }, ribGrad);
    el('stop', { offset: '55%', 'stop-color': palette.accent }, ribGrad);
    el('stop', { offset: '100%', 'stop-color': '#DC5644' }, ribGrad);

    // 深邃温暖瞳孔渐变（顶部深咖，底部暖棕微光，告别死黑）
    const irisGrad = el('radialGradient', { id: `iris-grad-${id}`, cx: '42%', cy: '35%', r: '65%' }, defs);
    el('stop', { offset: '0%', 'stop-color': '#2B2421' }, irisGrad);
    el('stop', { offset: '70%', 'stop-color': '#3C332F' }, irisGrad);
    el('stop', { offset: '100%', 'stop-color': '#5E4B42' }, irisGrad);

    // 柔焦腮红渐变
    const blushGrad = el('radialGradient', { id: `blush-grad-${id}`, cx: '50%', cy: '50%', r: '50%' }, defs);
    el('stop', { offset: '0%', 'stop-color': palette.blush, 'stop-opacity': '0.95' }, blushGrad);
    el('stop', { offset: '100%', 'stop-color': palette.blush, 'stop-opacity': '0' }, blushGrad);

    // 地面柔边阴影
    const shadowGrad = el('radialGradient', { id: `shadow-grad-${id}`, cx: '50%', cy: '50%', r: '50%' }, defs);
    el('stop', { offset: '0%', 'stop-color': palette.stroke, 'stop-opacity': '1' }, shadowGrad);
    el('stop', { offset: '100%', 'stop-color': palette.stroke, 'stop-opacity': '0' }, shadowGrad);
  }

  _appendPart(parent, partDef, palette) {
    if (!partDef) return;
    const shapes = Array.isArray(partDef) ? partDef : [partDef];
    for (const s of shapes) {
      if (s.tag === 'image' || s.type === 'image') {
        const attrs = {
          x: s.x ?? s.attrs?.x ?? 0,
          y: s.y ?? s.attrs?.y ?? 0,
          width: s.width ?? s.attrs?.width ?? 100,
          height: s.height ?? s.attrs?.height ?? 100,
          href: s.src ?? s.href ?? s.attrs?.href ?? '',
          preserveAspectRatio: s.preserveAspectRatio ?? 'xMidYMid meet',
          ...(s.attrs ?? {}),
        };
        if (s.src) attrs.href = s.src;
        el('image', attrs, parent);
        continue;
      }
      const attrs = { ...s.attrs };
      if (attrs.stroke === '$stroke') attrs.stroke = palette.stroke;
      if (attrs.fill === '$body') attrs.fill = `url(#paper-grad-${this._uid})`;
      if (attrs.fill === '$bodyFlat') attrs.fill = palette.body;
      if (attrs.fill === '$bodyShade') attrs.fill = palette.bodyShade;
      if (attrs.fill === '$foldShade') attrs.fill = `url(#fold-grad-${this._uid})`;
      if (attrs.fill === '$accent') attrs.fill = `url(#ribbon-grad-${this._uid})`;
      if (attrs.fill === '$stroke') attrs.fill = palette.stroke;
      if (attrs['stroke-width'] === '$sw') attrs['stroke-width'] = palette.strokeWidth;
      if (attrs.stroke && !attrs['stroke-linecap']) attrs['stroke-linecap'] = 'round';
      if (attrs.stroke && !attrs['stroke-linejoin']) attrs['stroke-linejoin'] = 'round';
      el(s.tag ?? 'path', attrs, parent);
    }
  }

  _buildFace(faceGroup, rig, palette, parts) {
    const eyeSpan = rig.eyeSpan ?? 19;
    const eyeY = rig.eyeY ?? 0;

    // 柔焦腮红（始终可微弱呈现一点元气，开心/害羞时加深）
    this.nodes.blushL = el(
      'ellipse',
      { cx: -eyeSpan - 7.5, cy: eyeY + 12.5, rx: 9.5, ry: 5.5, fill: `url(#blush-grad-${this._uid})`, opacity: 0.22 },
      faceGroup
    );
    this.nodes.blushR = el(
      'ellipse',
      { cx: eyeSpan + 7.5, cy: eyeY + 12.5, rx: 9.5, ry: 5.5, fill: `url(#blush-grad-${this._uid})`, opacity: 0.22 },
      faceGroup
    );

    // 左/右眼（防冲突嵌套：eyeRoot -> blinkWrap -> openGroup / closed / dizzy）
    this.nodes.eyes = { L: null, R: null };
    for (const side of ['L', 'R']) {
      const sign = side === 'L' ? -1 : 1;
      const eyeRoot = el('g', { transform: `translate(${sign * eyeSpan}, ${eyeY})` }, faceGroup);
      const blinkWrap = el('g', {}, eyeRoot);

      // 睁眼组
      const openGroup = el('g', {}, blinkWrap);
      const clipId = `eye-clip-${side}-${this._uid}`;
      const defs = el('defs', {}, this.svg);
      const clipPath = el('clipPath', { id: clipId }, defs);
      el('circle', { cx: 0, cy: 0, r: 12.6 }, clipPath);

      // 眼白底
      el(
        'circle',
        { cx: 0, cy: 0, r: 12.6, fill: '#FFFFFF', stroke: palette.stroke, 'stroke-width': 3.3 },
        openGroup
      );

      // 剪裁内部：深邃暖咖瞳孔 + 双高光 + 上下眼皮
      const inner = el('g', { 'clip-path': `url(#${clipId})` }, openGroup);
      const pupilGroup = el('g', {}, inner);
      el('circle', { cx: 0.3, cy: 0.6, r: 9.4, fill: `url(#iris-grad-${this._uid})` }, pupilGroup);
      el('path', { d: 'M -4.6 5.6 Q 0.3 8.8 5.2 5.6', fill: 'none', stroke: '#8A6F60', 'stroke-width': 1.8, 'stroke-linecap': 'round', opacity: 0.65 }, pupilGroup);
      el('circle', { cx: -2.9, cy: -2.7, r: 3.0, fill: '#FFFFFF' }, pupilGroup);
      el('circle', { cx: 3.1, cy: 2.8, r: 1.1, fill: '#FFFFFF', opacity: 0.9 }, pupilGroup);

      // 上眼皮（与暖米白纸色融合）
      const upperLid = el(
        'rect',
        {
          x: -20,
          y: -28,
          width: 40,
          height: 17,
          fill: palette.body,
          stroke: palette.stroke,
          'stroke-width': 3.1,
        },
        inner
      );
      // 下眼皮
      const lowerLid = el(
        'rect',
        {
          x: -20,
          y: 13,
          width: 40,
          height: 14,
          fill: palette.body,
          stroke: palette.stroke,
          'stroke-width': 2.7,
        },
        inner
      );

      // 外眼眶粗描边
      el(
        'circle',
        { cx: 0, cy: 0, r: 12.6, fill: 'none', stroke: palette.stroke, 'stroke-width': 3.3 },
        openGroup
      );

      // 闭眼-困/惬意（柔美弯月 + 外侧两根小睫毛）
      const closedSleepy = el('g', { display: 'none' }, eyeRoot);
      el(
        'path',
        {
          d: 'M -9.5 -1 Q 0 7.2 9.5 -1',
          fill: 'none',
          stroke: palette.stroke,
          'stroke-width': 3.0,
          'stroke-linecap': 'round',
        },
        closedSleepy
      );
      el(
        'path',
        {
          d: sign < 0 ? 'M -9.5 -1 L -13.2 -3.6 M -6.2 2.2 L -9.2 5.4' : 'M 9.5 -1 L 13.2 -3.6 M 6.2 2.2 L 9.2 5.4',
          fill: 'none',
          stroke: palette.stroke,
          'stroke-width': 2.2,
          'stroke-linecap': 'round',
        },
        closedSleepy
      );

      // 闭眼-害羞/开心弯笑眼
      const closedHappy = el('g', { display: 'none' }, eyeRoot);
      el(
        'path',
        {
          d: 'M -9 2.2 Q 0 -7.2 9 2.2',
          fill: 'none',
          stroke: palette.stroke,
          'stroke-width': 3.3,
          'stroke-linecap': 'round',
        },
        closedHappy
      );

      // 晕眩眼（清晰灵动螺旋蚊香眼）
      const dizzyEye = el('g', { display: 'none' }, eyeRoot);
      el(
        'path',
        {
          d: 'M 0 0 C 0 -3.2 4.0 -3.2 4.0 0 C 4.0 4.8 -4.8 4.8 -4.8 0 C -4.8 -6.6 7.0 -6.6 7.0 0 C 7.0 8.2 -8.2 8.2 -8.2 0.8',
          fill: 'none',
          stroke: palette.stroke,
          'stroke-width': 2.9,
          'stroke-linecap': 'round',
        },
        dizzyEye
      );

      // 眉毛（难过八字眉 / 生气倒八字眉）
      const brow = el(
        'path',
        {
          d: 'M -7.5 0 Q 0 -2 7.5 0',
          fill: 'none',
          stroke: palette.stroke,
          'stroke-width': 3.0,
          'stroke-linecap': 'round',
          opacity: 0,
        },
        eyeRoot
      );

      this.nodes.eyes[side] = {
        eyeRoot,
        blinkWrap,
        openGroup,
        pupilGroup,
        upperLid,
        lowerLid,
        closedSleepy,
        closedHappy,
        dizzyEye,
        brow,
        sign,
      };
    }

    // 嘴巴容器
    this.nodes.mouthGroup = el('g', { transform: `translate(0, ${rig.mouthY ?? 15.5})` }, faceGroup);
    this.nodes.mouths = {};
    const mouthDefs = {
      smile: [{ tag: 'path', attrs: { d: 'M -6 -1.5 Q 0 5 6 -1.5', fill: 'none', stroke: '$stroke', 'stroke-width': 3.0 } }],
      happy: [
        { tag: 'path', attrs: { d: 'M -8 -2.2 Q 0 -0.8 8 -2.2 Q 7 8.5 0 8.5 Q -7 8.5 -8 -2.2 Z', fill: '#E56D60', stroke: '$stroke', 'stroke-width': 2.8 } },
        { tag: 'path', attrs: { d: 'M -4.6 4.2 Q 0 1.8 4.6 4.2 Q 2.4 7.2 0 7.2 Q -2.4 7.2 -4.6 4.2 Z', fill: '#F8A99F', stroke: 'none' } },
      ],
      sad: [{ tag: 'path', attrs: { d: 'M -6.5 3.8 Q 0 -3.2 6.5 3.8', fill: 'none', stroke: '$stroke', 'stroke-width': 3.0 } }],
      surprised: [{ tag: 'ellipse', attrs: { cx: 0, cy: 1.8, rx: 3.8, ry: 5.0, fill: '#E56D60', stroke: '$stroke', 'stroke-width': 2.7 } }],
      angry: [{ tag: 'path', attrs: { d: 'M -6.2 2.2 Q -2.2 -1.2 0 1 Q 2.2 -1.2 6.2 2.2', fill: 'none', stroke: '$stroke', 'stroke-width': 2.9 } }],
      cat: [{ tag: 'path', attrs: { d: 'M -7.2 0 Q -3.6 4.8 0 0.6 Q 3.6 4.8 7.2 0', fill: 'none', stroke: '$stroke', 'stroke-width': 2.9 } }],
      wavy: [{ tag: 'path', attrs: { d: 'M -7.2 1 Q -3.6 -2.6 0 1 Q 3.6 4.6 7.2 1', fill: 'none', stroke: '$stroke', 'stroke-width': 2.9 } }],
      smug: [{ tag: 'path', attrs: { d: 'M -6.5 1.8 Q 1.0 4.5 7.5 -2.2', fill: 'none', stroke: '$stroke', 'stroke-width': 3.0 } }],
      thinking: [{ tag: 'path', attrs: { d: 'M -4.5 2.0 Q -0.5 0.5 3.5 2.2 Q 5.8 2.8 7.0 0.8', fill: 'none', stroke: '$stroke', 'stroke-width': 2.8 } }],
      ...(parts.customMouths ?? {}),
    };

    for (const [name, shapes] of Object.entries(mouthDefs)) {
      const g = el('g', { display: name === 'smile' ? '' : 'none' }, this.nodes.mouthGroup);
      this._appendPart(g, shapes, palette);
      this.nodes.mouths[name] = g;
    }
  }

  render(frame) {
    if (!this.svg || !this.petPack) return;
    const { pose, smoothFacing, expression, eyes, chains } = frame;
    const rig = this.petPack.rig;
    const ribbonSide = rig.ribbonSide ?? 1;

    // 0. 暗色背景自适应柔和外微光（保证深色网页上深炭灰轮廓与回形针同样清晰）
    const darkMode = frame.backdropMode === 'dark';
    this.nodes.root.style.filter = darkMode
      ? 'drop-shadow(0 0 2.4px rgba(255, 246, 236, 0.65)) drop-shadow(0 0 6px rgba(255, 246, 236, 0.25))'
      : '';

    // 1. 地面阴影
    this.nodes.shadow.setAttribute('transform', `scale(${pose.shadow.scaleX.toFixed(3)}, 1)`);
    this.nodes.shadow.setAttribute('opacity', (pose.shadow.opacity * 1.25).toFixed(3));

    // 2. 根节点
    const rootScaleX = pose.root.scaleX * smoothFacing;
    this.nodes.root.setAttribute(
      'transform',
      `translate(${pose.root.x.toFixed(2)}, ${pose.root.y.toFixed(2)}) scale(${rootScaleX.toFixed(3)}, ${pose.root.scaleY.toFixed(3)}) rotate(${pose.root.rot.toFixed(2)})`
    );

    // 3. 2.5D 透视参数
    const turn = pose.turn;
    const bodyWidthScale = 1 - turn * 0.15;

    // 4. 下半身骨
    const pLower = rig.bodyLowerPivot;
    this.nodes.bodyLower.setAttribute(
      'transform',
      `translate(${(pLower.x + pose.bodyLower.x).toFixed(2)}, ${(pLower.y + pose.bodyLower.y).toFixed(2)}) rotate(${pose.bodyLower.rot.toFixed(2)}) scale(${(pose.bodyLower.scaleX * bodyWidthScale).toFixed(3)}, ${pose.bodyLower.scaleY.toFixed(3)})`
    );

    // 腿部（行走时保持清晰步距，防止双脚内侧交叉重叠）
    const legSpread = 1 - turn * 0.24;
    const legLPivot = rig.legLPivot;
    const legRPivot = rig.legRPivot;
    this.nodes.legL.setAttribute(
      'transform',
      `translate(${(legLPivot.x * legSpread + pose.legL.x).toFixed(2)}, ${(legLPivot.y + pose.legL.y).toFixed(2)}) rotate(${pose.legL.rot.toFixed(2)})`
    );
    this.nodes.legR.setAttribute(
      'transform',
      `translate(${(legRPivot.x * legSpread + pose.legR.x).toFixed(2)}, ${(legRPivot.y + pose.legR.y).toFixed(2)}) rotate(${pose.legR.rot.toFixed(2)})`
    );

    // 5. 上半身骨（前景主体 + 后景代理同步变换，确保后景手臂永远在下半身后面！）
    const relUpperX = rig.bodyUpperPivot.x - pLower.x;
    const relUpperY = rig.bodyUpperPivot.y - pLower.y;
    const upperTf = `translate(${(relUpperX + pose.bodyUpper.x).toFixed(2)}, ${(relUpperY + pose.bodyUpper.y).toFixed(2)}) rotate(${pose.bodyUpper.rot.toFixed(2)}) scale(${pose.bodyUpper.scaleX.toFixed(3)}, ${pose.bodyUpper.scaleY.toFixed(3)})`;
    this.nodes.bodyUpper.setAttribute('transform', upperTf);
    this.nodes.bodyUpperBack.setAttribute('transform', upperTf);

    // 手臂动态 Draw Order：正面/坐/睡双臂都在身体后层，走路侧身时近侧臂切至前景摆动
    const nearArmInFront = turn > 0.25;
    if (nearArmInFront !== this._nearArmInFront) {
      this._nearArmInFront = nearArmInFront;
      const nearArm = ribbonSide > 0 ? this.nodes.armR : this.nodes.armL;
      const farArm = ribbonSide > 0 ? this.nodes.armL : this.nodes.armR;
      if (nearArmInFront) {
        this.nodes.armFrontSlot.appendChild(nearArm);
        this.nodes.armBackSlot.appendChild(farArm);
      } else {
        this.nodes.armBackSlot.appendChild(nearArm);
        this.nodes.armBackSlot.appendChild(farArm);
      }
    }

    const armLPivot = rig.armLPivot;
    const armRPivot = rig.armRPivot;
    const armLPosX = armLPivot.x + (ribbonSide > 0 ? turn * 14 : turn * 20);
    const armRPosX = armRPivot.x - (ribbonSide > 0 ? turn * 22 : turn * 14);
    this.nodes.armL.setAttribute(
      'transform',
      `translate(${(armLPosX + pose.armL.x).toFixed(2)}, ${(armLPivot.y + pose.armL.y).toFixed(2)}) rotate(${pose.armL.rot.toFixed(2)})`
    );
    this.nodes.armR.setAttribute(
      'transform',
      `translate(${(armRPosX + pose.armR.x).toFixed(2)}, ${(armRPivot.y + pose.armR.y).toFixed(2)}) rotate(${pose.armR.rot.toFixed(2)})`
    );

    if (this.nodes.ribbonKnot) {
      this.nodes.ribbonKnot.setAttribute('transform', `translate(${(ribbonSide * turn * 3).toFixed(2)}, 0)`);
    }

    const clipPivot = rig.clipPivot;
    const clipTf = `translate(${(clipPivot.x - ribbonSide * turn * 4).toFixed(2)}, ${clipPivot.y.toFixed(2)}) rotate(${pose.clip.rot.toFixed(2)})`;
    this.nodes.clipBack.setAttribute('transform', clipTf);
    this.nodes.clipFront.setAttribute('transform', clipTf);

    // 6. 顺滑 S 弯丝带渲染
    for (const [chainId, points] of Object.entries(chains)) {
      const entry = this.nodes.chainPaths[chainId];
      if (!entry) continue;
      const { body, shade, highlight } = buildRibbonPath(points, entry.config.widths);
      entry.bodyPath.setAttribute('d', body);
      entry.shadePath.setAttribute('d', shade);
      entry.hiPath.setAttribute('d', highlight);
    }

    // 7. 脸部骨 + 表情层 + 眼睛层
    const facePivot = rig.facePivot;
    const faceScaleX = 1 - turn * 0.1;
    this.nodes.face.setAttribute(
      'transform',
      `translate(${(facePivot.x + pose.face.x).toFixed(2)}, ${(facePivot.y + pose.face.y).toFixed(2)}) scale(${faceScaleX.toFixed(3)}, 1)`
    );

    // 柔焦腮红（支持独立滑杆覆盖 0~100%；默认留一丝元气淡粉 0.22）
    const blushOpacity = expression._blushForced ? expression.blush : Math.max(0.22, expression.blush ?? 0);
    this.nodes.blushL.setAttribute('opacity', blushOpacity.toFixed(2));
    this.nodes.blushR.setAttribute('opacity', blushOpacity.toFixed(2));

    const effectiveEyeStyle = pose.suppressEyes ? 'closed_sleepy' : (expression.eyeStyle ?? 'open');
    // 椭圆安全边界归一化：确保对角线极限视线 (±100, ±100) 时瞳孔依然圆润贴合眼眶、不生硬切边
    let gx = eyes.lookX;
    let gy = eyes.lookY;
    const gMag = Math.hypot(gx, gy);
    if (gMag > 1) {
      gx /= gMag;
      gy /= gMag;
    }
    const pupilDx = gx * 3.0 + (expression.pupilOffsetX ?? 0);
    const pupilDy = gy * 2.4 + (expression.pupilOffsetY ?? 0);

    for (const side of ['L', 'R']) {
      const eye = this.nodes.eyes[side];
      const perspScale = side === 'R' ? 1 - turn * 0.1 : 1;
      const baseScale = (expression.eyeScale ?? 1) * perspScale;

      eye.openGroup.setAttribute('display', effectiveEyeStyle === 'open' ? '' : 'none');
      eye.closedSleepy.setAttribute('display', effectiveEyeStyle === 'closed_sleepy' ? '' : 'none');
      eye.closedHappy.setAttribute('display', effectiveEyeStyle === 'closed_happy' ? '' : 'none');
      eye.dizzyEye.setAttribute('display', effectiveEyeStyle === 'dizzy' ? '' : 'none');

      if (effectiveEyeStyle === 'open') {
        eye.blinkWrap.setAttribute('transform', `scale(${baseScale.toFixed(3)}, ${(baseScale * eyes.blinkScaleY).toFixed(3)})`);
        const pScale = expression.pupilScale ?? 1;
        eye.pupilGroup.setAttribute('transform', `translate(${pupilDx.toFixed(2)}, ${pupilDy.toFixed(2)}) scale(${pScale.toFixed(3)})`);

        // 修正眼皮倾斜方向：lidFlat=true 时保持水平半眯（如得意表情）
        const upperDrop = (expression.upperLid ?? 0) * 11.5;
        const lidTilt = expression.lidFlat ? 0 : -(expression.browRot ?? 0) * eye.sign * 0.72;
        eye.upperLid.setAttribute('transform', `translate(0, ${upperDrop.toFixed(2)}) rotate(${lidTilt.toFixed(2)})`);
        const lowerRise = -(expression.lowerLid ?? 0) * 8;
        eye.lowerLid.setAttribute('transform', `translate(0, ${lowerRise.toFixed(2)})`);
      } else if (effectiveEyeStyle === 'dizzy') {
        eye.dizzyEye.setAttribute('transform', `rotate(${((frame.time * 240) % 360).toFixed(1)})`);
      }

      const showBrow = Boolean(expression.showBrow) && !pose.suppressEyes;
      eye.brow.setAttribute('opacity', showBrow ? '1' : '0');
      if (showBrow) {
        const asymY = expression.asymBrow ? (side === 'R' ? -4.5 : 1.5) : 0;
        const asymRot = expression.asymBrow ? (side === 'R' ? -18 : 6) : 0;
        const by = -13.2 + (expression.browY ?? 0) + asymY;
        const brot = -(expression.browRot ?? 0) * eye.sign + asymRot;
        eye.brow.setAttribute('transform', `translate(0, ${by.toFixed(2)}) rotate(${brot.toFixed(2)})`);
      }
    }

    // 嘴巴支持动作临时联动（如打哈欠张嘴）+ 切换时的柔和 Q 弹微缩放
    const activeMouth = pose.suppressEyes
      ? (pose.mouthOverride ?? 'smile')
      : (pose.mouthOverride ?? expression.mouth ?? 'smile');
    const mouthPop = frame.mouthPop ?? 1;
    this.nodes.mouthGroup.setAttribute(
      'transform',
      `translate(0, ${(rig.mouthY ?? 15.5).toFixed(1)}) scale(${mouthPop.toFixed(3)}, ${(2 - mouthPop).toFixed(3)})`
    );
    for (const [mName, mNode] of Object.entries(this.nodes.mouths)) {
      mNode.setAttribute('display', mName === activeMouth ? '' : 'none');
    }

    // 8. 骨骼/枢轴/物理节点调试叠加层
    if (this.nodes.debugLayer) {
      const showDbg = Boolean(frame.debugOverlay);
      this.nodes.debugLayer.setAttribute('display', showDbg ? '' : 'none');
      if (showDbg) {
        this._renderDebugOverlay(rig, pose, chains);
      }
    }
  }

  _renderDebugOverlay(rig, pose, chains) {
    const pLower = { x: rig.bodyLowerPivot.x + pose.bodyLower.x, y: rig.bodyLowerPivot.y + pose.bodyLower.y };
    const pUpper = { x: rig.bodyUpperPivot.x + pose.bodyLower.x + pose.bodyUpper.x, y: rig.bodyUpperPivot.y + pose.bodyLower.y + pose.bodyUpper.y };
    const pLegL = { x: pLower.x + rig.legLPivot.x + pose.legL.x, y: pLower.y + rig.legLPivot.y + pose.legL.y };
    const pLegR = { x: pLower.x + rig.legRPivot.x + pose.legR.x, y: pLower.y + rig.legRPivot.y + pose.legR.y };
    const pArmL = { x: pUpper.x + rig.armLPivot.x + pose.armL.x, y: pUpper.y + rig.armLPivot.y + pose.armL.y };
    const pArmR = { x: pUpper.x + rig.armRPivot.x + pose.armR.x, y: pUpper.y + rig.armRPivot.y + pose.armR.y };
    const pFace = { x: pUpper.x + rig.facePivot.x + pose.face.x, y: pUpper.y + rig.facePivot.y + pose.face.y };
    const pClip = { x: pUpper.x + rig.clipPivot.x, y: pUpper.y + rig.clipPivot.y };

    const seg = (a, b) => `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} L ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
    const bonePath = [
      seg({ x: 0, y: 0 }, pLower),
      seg(pLower, pLegL),
      seg(pLower, pLegR),
      seg(pLower, pUpper),
      seg(pUpper, pArmL),
      seg(pUpper, pArmR),
      seg(pUpper, pFace),
      seg(pUpper, pClip),
    ].join(' ');
    this.nodes.dbgBones.setAttribute('d', bonePath);

    // 遍历所有物理挂件链（不再硬编码 ribbon）
    const chainSegs = [];
    const chainNodes = [];
    if (chains) {
      for (const [cid, pts] of Object.entries(chains)) {
        if (pts && pts.length > 1) {
          chainSegs.push(
            `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} ` +
            pts.slice(1).map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
          );
          pts.forEach((p, i) => chainNodes.push([`${cid[0]}${i}`, p.x, p.y, '#ff6b00']));
        }
      }
    }
    this.nodes.dbgChainLine.setAttribute('d', chainSegs.join(' '));

    const dots = this.nodes.dbgDots;
    dots.innerHTML = '';
    const pivots = [
      ['root', 0, 0, '#00a8e8'],
      ['lower', pLower.x, pLower.y, '#00a8e8'],
      ['upper', pUpper.x, pUpper.y, '#00a8e8'],
      ['legL', pLegL.x, pLegL.y, '#00a8e8'],
      ['legR', pLegR.x, pLegR.y, '#00a8e8'],
      ['armL', pArmL.x, pArmL.y, '#00a8e8'],
      ['armR', pArmR.x, pArmR.y, '#00a8e8'],
      ['face', pFace.x, pFace.y, '#10b981'],
      ['clip', pClip.x, pClip.y, '#8b5cf6'],
      ...chainNodes,
    ];
    for (const [name, x, y, color] of pivots) {
      el('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: 3.4, fill: color, stroke: '#fff', 'stroke-width': 1.2 }, dots);
      const txt = el('text', {
        x: (x + 5).toFixed(1), y: (y + 3).toFixed(1),
        'font-size': 8, 'font-family': 'monospace', 'font-weight': 'bold',
        fill: color,
      }, dots);
      txt.textContent = name;
    }
  }

  destroy() {
    if (this.svg && this.svg.parentNode) {
      this.svg.parentNode.removeChild(this.svg);
    }
    this.svg = null;
    this.nodes = {};
  }
}
