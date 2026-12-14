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

  const shadePts = points.slice(0, -1).map((p, i) => ({
    x: p.x * 0.45 + rightEdge[i].x * 0.55,
    y: p.y * 0.45 + rightEdge[i].y * 0.55,
  }));
  // 用丝带右外边界扩边闭合构造干净的双色明暗分割区块（配合 clipPath 裁剪后完美贴合外轮廓）
  const outerShadePts = rightEdge.slice(0, -1).map((re, i) => ({
    x: points[i].x + (re.x - points[i].x) * 1.45,
    y: points[i].y + (re.y - points[i].y) * 1.45,
  }));
  const shadeArea =
    shadePts.length >= 2
      ? buildSmoothCurve(shadePts) +
        buildSmoothCurve([...outerShadePts].reverse()).replace(/^M\s+/, ' L ') +
        ' Z'
      : '';
  // 亮面高光丝带（沿左侧受光边缘）
  const hiPts = points.slice(0, -1).map((p, i) => ({
    x: p.x * 0.42 + leftEdge[i].x * 0.58,
    y: p.y * 0.42 + leftEdge[i].y * 0.58,
  }));

  return {
    body,
    shade: shadeArea,
    highlight: buildSmoothCurve(hiPts),
  };
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

export class SvgPuppetRenderer {
  constructor() {
    this.container = null;
    this.petPack = null;
    this.svg = null;
    this.nodes = {};
    this._armDepth = { nearInFront: false, farInFront: false };
    this._uid = Math.random().toString(36).slice(2, 7);
  }

  mount(container, petPack) {
    this.destroy();
    this.container = container;
    this.petPack = petPack;
    this._armDepth = { nearInFront: false, farInFront: false };

    const vb = petPack.viewBox ?? { width: 260, height: 260, originX: 130, originY: 224 };
    const palette = petPack.palette;
    const rig = petPack.rig;
    const parts = petPack.parts;
    const ribbonSide = rig.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const nearSide = fwd < 0 ? 'L' : 'R';

    this.svg = el('svg', {
      viewBox: `0 0 ${vb.width} ${vb.height}`,
      width: '100%',
      height: '100%',
      style: 'overflow: visible; user-select: none; display: block;',
    });

    // 定义全局渐变、物理链裁剪路径与柔光
    const defs = this._buildDefs(palette);

    const stage = el('g', { transform: `translate(${vb.originX}, ${vb.originY})` }, this.svg);

    // 0. 地面柔影（pose.shadow 数据此前从未渲染，宠物像贴纸浮着）
    this.nodes.groundShadow = el('ellipse', {
      cx: 0, cy: 5, rx: 46, ry: 8.5,
      fill: `url(#shadow-grad-${this._uid})`, opacity: 0.2,
    }, stage);

    // 1. 根节点
    this.nodes.root = el('g', {}, stage);

    // 2. 纸后层：回形针后片（同步 bodyFrame 刚体位移与旋转，但始终渲染在最底层纸后）
    this.nodes.backGroup = el('g', {}, this.nodes.root);
    this.nodes.clipBack = el('g', {}, this.nodes.backGroup);
    this._appendPart(this.nodes.clipBack, parts.clipBack, palette);

    // 3. 物理挂件链层（位于身体/双腿/手臂之后，永不遮挡脸部、躯干与同侧手臂）
    this.nodes.chainsBack = el('g', {}, this.nodes.root);
    this.nodes.chainPaths = {};
    if (petPack.chains) {
      for (const [chainId, cfg] of Object.entries(petPack.chains)) {
        const clipId = `ribbon-clip-${chainId}-${this._uid}`;
        const clipNode = el('clipPath', { id: clipId }, defs);
        const clipPathShape = el('path', {}, clipNode);

        const g = el('g', {}, this.nodes.chainsBack);
        const innerClipped = el('g', { 'clip-path': `url(#${clipId})` }, g);
        const fillPath = el('path', { fill: `url(#ribbon-grad-${this._uid})`, stroke: 'none' }, innerClipped);
        const shadePath = el('path', { fill: cfg.shade ?? palette.accentDark, stroke: 'none', opacity: 0.72 }, innerClipped);
        const hiPath = el(
          'path',
          {
            fill: 'none',
            stroke: '#FFA796',
            'stroke-width': 2.6,
            'stroke-linecap': 'round',
            opacity: 0.45,
          },
          innerClipped
        );
        const strokePath = el(
          'path',
          {
            fill: 'none',
            stroke: palette.stroke,
            'stroke-width': palette.strokeWidth,
            'stroke-linejoin': 'round',
            'stroke-linecap': 'round',
          },
          g
        );
        this.nodes.chainPaths[chainId] = { clipPathShape, fillPath, shadePath, hiPath, strokePath, config: cfg };
      }
    }

    // 4. 双腿（位于身体下缘之后、物理链之前，按远近腿分层防止交叉透底）
    this.nodes.legFarSlot = el('g', {}, this.nodes.root);
    this.nodes.legNearSlot = el('g', {}, this.nodes.root);
    this.nodes.legL = el('g', {}, nearSide === 'L' ? this.nodes.legNearSlot : this.nodes.legFarSlot);
    this._appendPart(this.nodes.legL, parts.legL, palette);
    this.nodes.legR = el('g', {}, nearSide === 'R' ? this.nodes.legNearSlot : this.nodes.legFarSlot);
    this._appendPart(this.nodes.legR, parts.legR, palette);

    // 5. 后景手臂容器（待机/跃起手臂贴在纸缘后方，且稳稳压在丝带链前面）
    this.nodes.armBackGroup = el('g', {}, this.nodes.root);
    this.nodes.armBackSlot = el('g', {}, this.nodes.armBackGroup);
    this.nodes.armL = el('g', {}, this.nodes.armBackSlot);
    this._appendPart(this.nodes.armL, parts.armL, palette);
    this.nodes.armR = el('g', {}, this.nodes.armBackSlot);
    this._appendPart(this.nodes.armR, parts.armR, palette);

    // 6. 一体化身体前景框架（平移 + 旋转；内部 bodyWidthWrap 单独承载 2.5D 纸宽缩放，确保手脚/回形针/结不被压扁）
    this.nodes.bodyFrame = el('g', {}, this.nodes.root);
    this.nodes.bodyWidthWrap = el('g', {}, this.nodes.bodyFrame);
    this._appendPart(this.nodes.bodyWidthWrap, parts.body, palette);

    // 丝带绳结（紧扣纸角随纸宽同步追踪）
    if (parts.ribbonKnot) {
      this.nodes.ribbonKnot = el('g', {}, this.nodes.bodyFrame);
      this._appendPart(this.nodes.ribbonKnot, parts.ribbonKnot, palette);
    }

    // 回形针前景段（压在书签正面）
    this.nodes.clipFront = el('g', {}, this.nodes.bodyFrame);
    this._appendPart(this.nodes.clipFront, parts.clipFront, palette);

    // 7. 脸部骨（独立 2.5D 透视挤压与远眼隐藏）
    this.nodes.face = el('g', {}, this.nodes.bodyFrame);
    this._buildFace(this.nodes.face, rig, palette, parts);

    // 8. 前景手臂槽（侧身或伸手/理毛/坐姿撑地等物理前景手臂）
    this.nodes.armFrontSlot = el('g', {}, this.nodes.bodyFrame);

    // 9. 骨骼/枢轴/部件调试叠加层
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

    const shadowGrad = el('radialGradient', { id: `shadow-grad-${id}`, cx: '50%', cy: '50%', r: '50%' }, defs);
    el('stop', { offset: '0%', 'stop-color': '#4A3A32', 'stop-opacity': '0.55' }, shadowGrad);
    el('stop', { offset: '70%', 'stop-color': '#4A3A32', 'stop-opacity': '0.28' }, shadowGrad);
    el('stop', { offset: '100%', 'stop-color': '#4A3A32', 'stop-opacity': '0' }, shadowGrad);

    // 柔焦腮红渐变
    const blushGrad = el('radialGradient', { id: `blush-grad-${id}`, cx: '50%', cy: '50%', r: '50%' }, defs);
    el('stop', { offset: '0%', 'stop-color': palette.blush, 'stop-opacity': '0.95' }, blushGrad);
    el('stop', { offset: '100%', 'stop-color': palette.blush, 'stop-opacity': '0' }, blushGrad);
    return defs;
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

    // 柔焦腮红（支持独立滑杆覆盖 0~100%；默认留一丝元气淡粉 0.24）
    this.nodes.blushL = el(
      'ellipse',
      { cx: -eyeSpan - 7.5, cy: eyeY + 13.5, rx: 11.5, ry: 6.2, fill: `url(#blush-grad-${this._uid})`, opacity: 0.36 },
      faceGroup
    );
    this.nodes.blushR = el(
      'ellipse',
      { cx: eyeSpan + 7.5, cy: eyeY + 13.5, rx: 11.5, ry: 6.2, fill: `url(#blush-grad-${this._uid})`, opacity: 0.36 },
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
      el('circle', { cx: 0, cy: 0, r: 12.3 }, clipPath);

      // 眼白底
      el(
        'circle',
        { cx: 0, cy: 0, r: 12.3, fill: '#FFFFFF', stroke: palette.stroke, 'stroke-width': 3.5 },
        openGroup
      );

      // 剪裁内部：深邃暖咖瞳孔 + 双高光 + 上下眼皮
      const inner = el('g', { 'clip-path': `url(#${clipId})` }, openGroup);
      const pupilGroup = el('g', {}, inner);
      el('circle', { cx: 0, cy: 0.6, r: 9.0, fill: `url(#iris-grad-${this._uid})` }, pupilGroup);
      el('path', { d: 'M -4.6 5.4 Q 0 8.6 4.6 5.4', fill: 'none', stroke: '#8A6F60', 'stroke-width': 1.6, 'stroke-linecap': 'round', opacity: 0.65 }, pupilGroup);
      el('circle', { cx: -2.8, cy: -2.7, r: 3.0, fill: '#FFFFFF' }, pupilGroup);
      el('circle', { cx: 3.0, cy: 2.9, r: 1.15, fill: '#FFFFFF', opacity: 0.9 }, pupilGroup);

      // 上眼皮（无缝纸色遮罩 + 仅下沿柔弧细描边，彻底告别方框黑条切眼）
      const upperLid = el('g', {}, inner);
      el('path', { d: 'M -20 -32 L 20 -32 L 20 -13.2 Q 0 -11.4 -20 -13.2 Z', fill: palette.body, stroke: 'none' }, upperLid);
      el('path', { d: 'M -15 -13.2 Q 0 -11.4 15 -13.2', fill: 'none', stroke: palette.stroke, 'stroke-width': 2.5, 'stroke-linecap': 'round' }, upperLid);

      // 下眼皮（无缝纸色遮罩 + 仅上沿笑眼轻弧）
      const lowerLid = el('g', {}, inner);
      el('path', { d: 'M -20 28 L 20 28 L 20 14.0 Q 0 11.2 -20 14.0 Z', fill: palette.body, stroke: 'none' }, lowerLid);
      el('path', { d: 'M -15 14.0 Q 0 11.2 15 14.0', fill: 'none', stroke: palette.stroke, 'stroke-width': 2.2, 'stroke-linecap': 'round' }, lowerLid);

      // 外眼眶粗描边
      el(
        'circle',
        { cx: 0, cy: 0, r: 12.3, fill: 'none', stroke: palette.stroke, 'stroke-width': 3.5 },
        openGroup
      );

      // 闭眼-困/惬意（柔美弯月 + 外侧两根小睫毛）
      const closedSleepy = el('g', { display: 'none' }, eyeRoot);
      el(
        'path',
        {
          d: 'M -8.0 -0.8 Q 0 6.2 8.0 -0.8',
          fill: 'none',
          stroke: palette.stroke,
          'stroke-width': 2.8,
          'stroke-linecap': 'round',
        },
        closedSleepy
      );
      el(
        'path',
        {
          d: sign < 0 ? 'M -8.0 -0.8 L -11.2 -3.2 M -5.2 2.0 L -7.8 4.8' : 'M 8.0 -0.8 L 11.2 -3.2 M 5.2 2.0 L 7.8 4.8',
          fill: 'none',
          stroke: palette.stroke,
          'stroke-width': 2.1,
          'stroke-linecap': 'round',
        },
        closedSleepy
      );

      // 闭眼-害羞/开心弯笑眼
      const closedHappy = el('g', { display: 'none' }, eyeRoot);
      el(
        'path',
        {
          d: 'M -7.6 1.8 Q 0 -6.2 7.6 1.8',
          fill: 'none',
          stroke: palette.stroke,
          'stroke-width': 3.1,
          'stroke-linecap': 'round',
        },
        closedHappy
      );

      // 晕眩眼（对照设计稿：左眼清晰螺旋 + 右眼斜叉 X）
      const dizzyEye = el('g', { display: 'none' }, eyeRoot);
      if (side === 'L') {
        el(
          'path',
          {
            d: 'M 0 0 C 0 -2.8 3.5 -2.8 3.5 0 C 3.5 4.4 -4.4 4.4 -4.4 0 C -4.4 -6.0 6.4 -6.0 6.4 0 C 6.4 7.4 -7.4 7.4 -7.4 0.8',
            fill: 'none',
            stroke: palette.stroke,
            'stroke-width': 2.8,
            'stroke-linecap': 'round',
          },
          dizzyEye
        );
      } else {
        el(
          'path',
          {
            d: 'M -6.4 -6.4 L 6.4 6.4 M 6.4 -6.4 L -6.4 6.4',
            fill: 'none',
            stroke: palette.stroke,
            'stroke-width': 3.0,
            'stroke-linecap': 'round',
          },
          dizzyEye
        );
      }

      // 眉毛（难过八字眉 / 生气倒八字眉）
      const brow = el(
        'path',
        {
          d: 'M -6.4 0 Q 0 -1.8 6.4 0',
          fill: 'none',
          stroke: palette.stroke,
          'stroke-width': 2.8,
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

    // 嘴巴容器（带纸边轮廓裁剪，侧面时紧贴前轮廓收口而不浮于脸中或穿边）
    const mouthDefsEl = el('defs', {}, this.svg);
    const mouthClipId = `mouth-clip-${this._uid}`;
    const mouthClip = el('clipPath', { id: mouthClipId }, mouthDefsEl);
    this.nodes.mouthClipRect = el('rect', { x: -42.4, y: -18, width: 84.8, height: 64 }, mouthClip);
    const mouthWrap = el('g', { 'clip-path': `url(#${mouthClipId})` }, faceGroup);
    this.nodes.mouthGroup = el('g', { transform: `translate(0, ${rig.mouthY ?? 15.5})` }, mouthWrap);
    this.nodes.mouths = {};
    const mouthDefs = {
      smile: [{ tag: 'path', attrs: { d: 'M -7.0 -1.4 Q 0 6.0 7.0 -1.4', fill: 'none', stroke: '$stroke', 'stroke-width': 3.0 } }],
      happy: [
        { tag: 'path', attrs: { d: 'M -8.4 -2.0 Q 0 -0.2 8.4 -2.0 C 8.0 8.2 -8.0 8.2 -8.4 -2.0 Z', fill: '#E56D60', stroke: '$stroke', 'stroke-width': 2.8 } },
        { tag: 'path', attrs: { d: 'M -4.8 3.4 Q 0 1.0 4.8 3.4 C 3.4 7.0 -3.4 7.0 -4.8 3.4 Z', fill: '#F8A99F', stroke: 'none' } },
      ],
      sad: [{ tag: 'path', attrs: { d: 'M -6.8 4.2 Q 0 -2.8 6.8 4.2', fill: 'none', stroke: '$stroke', 'stroke-width': 3.0 } }],
      surprised: [{ tag: 'ellipse', attrs: { cx: 0, cy: 1.6, rx: 3.6, ry: 4.6, fill: '#E56D60', stroke: '$stroke', 'stroke-width': 2.7 } }],
      angry: [{ tag: 'path', attrs: { d: 'M -6.4 3.4 Q 0 -2.6 6.4 3.4', fill: 'none', stroke: '$stroke', 'stroke-width': 3.0 } }],
      cat: [{ tag: 'path', attrs: { d: 'M -7.2 0 Q -3.6 4.8 0 0.6 Q 3.6 4.8 7.2 0', fill: 'none', stroke: '$stroke', 'stroke-width': 2.9 } }],
      wavy: [{ tag: 'path', attrs: { d: 'M -7.6 1 Q -3.8 -2.6 0 1 Q 3.8 4.6 7.6 1', fill: 'none', stroke: '$stroke', 'stroke-width': 2.9 } }],
      smug: [{ tag: 'path', attrs: { d: 'M -6.8 1.4 Q 1.0 4.6 7.6 -2.0', fill: 'none', stroke: '$stroke', 'stroke-width': 3.0 } }],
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
      ? 'drop-shadow(0 0 1.6px rgba(255, 246, 236, 0.45))'
      : '';

    // 1. 根节点
    const rootScaleX = pose.root.scaleX * smoothFacing;
    this.nodes.root.setAttribute(
      'transform',
      `translate(${pose.root.x.toFixed(2)}, ${pose.root.y.toFixed(2)}) scale(${rootScaleX.toFixed(3)}, ${pose.root.scaleY.toFixed(3)}) rotate(${pose.root.rot.toFixed(2)})`
    );

    if (this.nodes.groundShadow) {
      const sh = pose.shadow ?? { scaleX: 1, opacity: 0.2 };
      const lift = clamp(-pose.root.y, 0, 90);
      this.nodes.groundShadow.setAttribute('cx', (pose.root.x * smoothFacing).toFixed(2));
      this.nodes.groundShadow.setAttribute('rx', (46 * (sh.scaleX ?? 1) * (1 - lift / 260)).toFixed(2));
      this.nodes.groundShadow.setAttribute('opacity', ((sh.opacity ?? 0.2) * (1 - lift / 160)).toFixed(3));
    }

    // 2.5D 透视与物理方向参数
    const turn = clamp(pose.turn ?? 0, 0, 1);
    const bodyWidthScale = 1 - 0.24 * Math.pow(turn, 0.92);
    const fwd = ribbonSide > 0 ? -1 : 1; // 局部面对方向 (-1 = 向左，+1 = 向右)
    const nearSide = fwd < 0 ? 'L' : 'R';
    const farSide = fwd < 0 ? 'R' : 'L';
    const pBody = rig.bodyPivot;

    // 2. 身体骨刚体框架 + 纸片独立宽度缩放
    const bodyFrameTf = `translate(${(pBody.x + pose.body.x).toFixed(2)}, ${(pBody.y + pose.body.y).toFixed(2)}) rotate(${pose.body.rot.toFixed(2)})`;
    this.nodes.backGroup.setAttribute('transform', bodyFrameTf);
    this.nodes.armBackGroup.setAttribute('transform', bodyFrameTf);
    this.nodes.bodyFrame.setAttribute('transform', bodyFrameTf);
    this.nodes.bodyWidthWrap.setAttribute(
      'transform',
      `scale(${(pose.body.scaleX * bodyWidthScale).toFixed(3)}, ${pose.body.scaleY.toFixed(3)})`
    );

    // 3. 腿部（接地不随微倾悬浮；turn 越大两腿向中轴收拢，turn=1 静态时远侧腿完全隐藏，步态大步时自动显露）
    const legSpread = 1 - 0.92 * Math.pow(turn, 0.85);
    const legLPivot = rig.legLPivot;
    const legRPivot = rig.legRPivot;
    const strideSep = Math.max(
      Math.abs(pose.legL.rot - pose.legR.rot),
      Math.abs(pose.legL.y - pose.legR.y) * 1.5,
      Math.abs(pose.legL.x - pose.legR.x)
    );
    const hideWeight = turn > 0.7 ? clamp((turn - 0.7) / 0.2, 0, 1) * (1 - clamp(strideSep / 6, 0, 1)) : 0;
    const farLegAlpha = pose.farLegFaceFwd ? 1 : 1 - hideWeight;
    const flipFarFoot = Boolean(pose.farLegFaceFwd) || turn >= 0.34;

    for (const side of ['L', 'R']) {
      const isFar = side === farSide;
      const node = side === 'L' ? this.nodes.legL : this.nodes.legR;
      const piv = side === 'L' ? legLPivot : legRPivot;
      const pLeg = side === 'L' ? pose.legL : pose.legR;
      const lx = pBody.x + pose.body.x + piv.x * legSpread + pLeg.x;
      const ly = pBody.y + pose.body.y + piv.y + pLeg.y;
      const sx = isFar && flipFarFoot ? -1 : 1;
      node.setAttribute('transform', `translate(${lx.toFixed(2)}, ${ly.toFixed(2)}) rotate(${pLeg.rot.toFixed(2)}) scale(${sx}, 1)`);
      if (isFar) {
        node.setAttribute('display', farLegAlpha <= 0.02 ? 'none' : '');
        node.setAttribute('opacity', farLegAlpha.toFixed(2));
      } else {
        node.setAttribute('display', '');
        node.setAttribute('opacity', '1');
      }
    }

    // 4. 手臂物理分层：正面/垂臂默认走纸后；转侧近臂与前伸/舔毛/坐姿撑地切到前景；半转至全侧面时远臂隐藏
    const nearInFront = (nearSide === 'L' ? pose.armLInFront : pose.armRInFront) ?? (turn > 0.22);
    const farInFront = (farSide === 'L' ? pose.armLInFront : pose.armRInFront) ?? false;
    const nearArmNode = nearSide === 'L' ? this.nodes.armL : this.nodes.armR;
    const farArmNode = farSide === 'L' ? this.nodes.armL : this.nodes.armR;
    if (nearInFront !== this._armDepth.nearInFront || farInFront !== this._armDepth.farInFront) {
      this._armDepth = { nearInFront, farInFront };
      (nearInFront ? this.nodes.armFrontSlot : this.nodes.armBackSlot).appendChild(nearArmNode);
      (farInFront ? this.nodes.armFrontSlot : this.nodes.armBackSlot).appendChild(farArmNode);
    }

    const farArmFade = (farInFront || pose.showFarArm) ? 1 : 1 - clamp((turn - 0.34) / 0.16, 0, 1);
    const armTurnRatio = Math.pow(turn, 0.85);
    for (const side of ['L', 'R']) {
      const isNear = side === nearSide;
      const node = side === 'L' ? this.nodes.armL : this.nodes.armR;
      const piv = side === 'L' ? rig.armLPivot : rig.armRPivot;
      const pArm = side === 'L' ? pose.armL : pose.armR;
      const ax = (isNear ? lerp(piv.x, fwd * 2, armTurnRatio) : lerp(piv.x, -fwd * 6, turn)) + pArm.x;
      const ay = piv.y * pose.body.scaleY + pArm.y;
      node.setAttribute('transform', `translate(${ax.toFixed(2)}, ${ay.toFixed(2)}) rotate(${pArm.rot.toFixed(2)})`);
      if (!isNear) {
        node.setAttribute('display', farArmFade <= 0.02 ? 'none' : '');
        node.setAttribute('opacity', farArmFade.toFixed(2));
      } else {
        node.setAttribute('display', '');
        node.setAttribute('opacity', '1');
      }
    }

    // 丝带绳结与挂件链锚点严格保持一致（紧抱缩窄后的背面纸角）
    if (this.nodes.ribbonKnot) {
      const firstChain = this.petPack.chains ? Object.values(this.petPack.chains)[0] : null;
      const rawAx = firstChain?.anchorX ?? ribbonSide * 47.5;
      const rawAy = firstChain?.anchorY ?? -117;
      const dxKnot = rawAx * (pose.body.scaleX * bodyWidthScale) + ribbonSide * turn * 1.5 - rawAx;
      const dyKnot = rawAy * pose.body.scaleY - rawAy;
      this.nodes.ribbonKnot.setAttribute('transform', `translate(${dxKnot.toFixed(2)}, ${dyKnot.toFixed(2)})`);
    }

    const clipPivot = rig.clipPivot;
    const clipX = clipPivot.x * (1 - turn * 0.78) - ribbonSide * turn * 1.5 + (pose.clip.x || 0);
    const clipY = clipPivot.y * pose.body.scaleY + (pose.clip.y || 0);
    const clipTf = `translate(${clipX.toFixed(2)}, ${clipY.toFixed(2)}) rotate(${pose.clip.rot.toFixed(2)})`;
    this.nodes.clipBack.setAttribute('transform', clipTf);
    this.nodes.clipFront.setAttribute('transform', clipTf);
    // 施法变体回形针发光（墨迹点亮/磁吸/环绕光点）：柔和金色 drop-shadow，随 clipGlow 渐入渐出
    const clipGlow = clamp(pose.clipGlow ?? 0, 0, 1.5);
    const clipFilter = clipGlow > 0.02
      ? `drop-shadow(0 0 ${(3 + 5 * clipGlow).toFixed(1)}px rgba(224, 192, 120, ${(0.55 + 0.3 * Math.min(1, clipGlow)).toFixed(2)}))`
      : '';
    if (this.nodes.clipBack.style.filter !== clipFilter) this.nodes.clipBack.style.filter = clipFilter;
    if (this.nodes.clipFront.style.filter !== clipFilter) this.nodes.clipFront.style.filter = clipFilter;

    // 5. 顺滑 S 弯双色矢量裁剪丝带渲染
    for (const [chainId, points] of Object.entries(chains)) {
      const entry = this.nodes.chainPaths[chainId];
      if (!entry) continue;
      const { body, shade, highlight } = buildRibbonPath(points, entry.config.widths);
      entry.clipPathShape.setAttribute('d', body);
      entry.fillPath.setAttribute('d', body);
      entry.shadePath.setAttribute('d', shade);
      entry.hiPath.setAttribute('d', highlight);
      entry.strokePath.setAttribute('d', body);
    }

    // 6. 脸部 2.5D 透视投影（半转时远眼缩小并向近眼收拢不出脸；全侧面只留单眼贴前缘）
    const facePivot = rig.facePivot;
    this.nodes.face.setAttribute(
      'transform',
      `translate(${(facePivot.x + pose.face.x).toFixed(2)}, ${((facePivot.y + pose.face.y) * pose.body.scaleY).toFixed(2)})`
    );

    const halfW = (rig.bodyHalfWidth ?? 46) * bodyWidthScale;
    const eyeSpan = rig.eyeSpan ?? 19.5;
    // 真实 3D 转头透视：朝左看时，右脸颊眼（camSide）面向镜头保持更大并在侧面保留；左轮廓外侧眼（outerSide）透视缩窄并先转至脑后
    const camSide = fwd < 0 ? 'R' : 'L';
    const outerSide = fwd < 0 ? 'L' : 'R';
    const tFirst = clamp(turn / 0.5, 0, 1);
    const tSecond = clamp((turn - 0.5) / 0.5, 0, 1);

    const outerStartX = fwd * eyeSpan;
    const outerMidX = fwd * Math.max(8, halfW - 12.0);
    const outerEndX = fwd * Math.max(7, halfW - 9.0);
    const outerEyeX = turn <= 0.5
      ? lerp(outerStartX, outerMidX, tFirst)
      : lerp(outerMidX, outerEndX, clamp((turn - 0.5) / 0.14, 0, 1));
    const outerEyeFade = 1 - clamp((turn - 0.48) / 0.06, 0, 1);
    const outerScaleX = lerp(1, 0.56, tFirst) * lerp(1, 0.25, clamp((turn - 0.48) / 0.06, 0, 1));
    const outerScaleY = lerp(1, 0.9, tFirst);

    const camStartX = -fwd * eyeSpan;
    const camMidX = -fwd * 2.0;
    const camEndX = fwd * Math.max(8, halfW - 11.2);
    const camEyeX = turn <= 0.5
      ? lerp(camStartX, camMidX, tFirst)
      : lerp(camMidX, camEndX, Math.pow(tSecond, 0.9));
    const camScaleX = lerp(1, 0.88, tFirst) * lerp(1, 0.77, tSecond);
    const camScaleY = lerp(1, 0.98, tFirst) * lerp(1, 0.96, tSecond);

    const eyeY = rig.eyeY ?? 0;
    const eyePos = {
      [camSide]: { x: camEyeX, sx: camScaleX, sy: camScaleY, fade: 1 },
      [outerSide]: { x: outerEyeX, sx: outerScaleX, sy: outerScaleY, fade: outerEyeFade },
    };

    // 柔焦腮红跟随眼睛立体位置与显隐
    const blushOpacity = expression._blushForced ? expression.blush : Math.max(0.36, expression.blush ?? 0);
    this.nodes.blushL.setAttribute('cx', (eyePos.L.x - 6.5 * eyePos.L.sx).toFixed(2));
    this.nodes.blushL.setAttribute('cy', (eyeY + 13.5).toFixed(2));
    this.nodes.blushL.setAttribute('opacity', (blushOpacity * eyePos.L.fade).toFixed(2));
    this.nodes.blushR.setAttribute('cx', (eyePos.R.x + 6.5 * eyePos.R.sx).toFixed(2));
    this.nodes.blushR.setAttribute('cy', (eyeY + 13.5).toFixed(2));
    this.nodes.blushR.setAttribute('opacity', (blushOpacity * eyePos.R.fade).toFixed(2));

    const effectiveEyeStyle = pose.suppressEyes ? (pose.suppressedEyeStyle || 'closed_sleepy') : (expression.eyeStyle ?? 'open');
    let gx = eyes.lookX;
    let gy = eyes.lookY;
    const gMag = Math.hypot(gx, gy);
    if (gMag > 1) {
      gx /= gMag;
      gy /= gMag;
    }
    // 转侧时抑制反向后瞥（防止侧面时眼珠反贴耳后），并略向前缘引导聚焦
    const gxAdj = gx * fwd < 0 ? gx * lerp(1, 0.2, clamp((turn - 0.35) / 0.5, 0, 1)) : gx;
    const turnLookBias = fwd * 2.0 * Math.pow(turn, 0.9);
    const pupilDx = gxAdj * 3.0 + turnLookBias + (expression.pupilOffsetX ?? 0);
    const pupilDy = gy * 2.4 + (expression.pupilOffsetY ?? 0);

    for (const side of ['L', 'R']) {
      const eye = this.nodes.eyes[side];
      const ep = eyePos[side];
      eye.eyeRoot.setAttribute('display', ep.fade <= 0.02 ? 'none' : '');
      eye.eyeRoot.setAttribute('opacity', ep.fade.toFixed(2));
      eye.eyeRoot.setAttribute('transform', `translate(${ep.x.toFixed(2)}, ${eyeY.toFixed(2)}) scale(${ep.sx.toFixed(3)}, ${ep.sy.toFixed(3)})`);

      const eScale = expression.eyeScale ?? 1;
      eye.openGroup.setAttribute('display', effectiveEyeStyle === 'open' ? '' : 'none');
      eye.closedSleepy.setAttribute('display', effectiveEyeStyle === 'closed_sleepy' ? '' : 'none');
      eye.closedHappy.setAttribute('display', effectiveEyeStyle === 'closed_happy' ? '' : 'none');
      eye.dizzyEye.setAttribute('display', effectiveEyeStyle === 'dizzy' ? '' : 'none');

      if (effectiveEyeStyle === 'open') {
        eye.blinkWrap.setAttribute('transform', `scale(${eScale.toFixed(3)}, ${(eScale * eyes.blinkScaleY).toFixed(3)})`);
        const pScale = expression.pupilScale ?? 1;
        eye.pupilGroup.setAttribute('transform', `translate(${pupilDx.toFixed(2)}, ${pupilDy.toFixed(2)}) scale(${pScale.toFixed(3)})`);

        const upperDrop = (expression.upperLid ?? 0) * 14.0;
        const lidTilt = expression.lidFlat ? 0 : -(expression.browRot ?? 0) * eye.sign * 0.72;
        eye.upperLid.setAttribute('transform', `translate(0, ${upperDrop.toFixed(2)}) rotate(${lidTilt.toFixed(2)})`);
        const lowerRise = -(expression.lowerLid ?? 0) * 14.0;
        eye.lowerLid.setAttribute('transform', `translate(0, ${lowerRise.toFixed(2)})`);
      } else if (effectiveEyeStyle === 'dizzy' && side === 'L') {
        eye.dizzyEye.setAttribute('transform', `rotate(${((frame.time * 240) % 360).toFixed(1)})`);
      }

      const showBrow = Boolean(expression.showBrow) && !pose.suppressEyes;
      eye.brow.setAttribute('opacity', showBrow ? '1' : '0');
      if (showBrow) {
        const asymY = expression.asymBrow ? (side === 'R' ? -4.0 : 1.2) : 0;
        const asymRot = expression.asymBrow ? (side === 'R' ? -18 : 6) : 0;
        const by = -13.4 + (expression.browY ?? 0) + asymY;
        const brot = -(expression.browRot ?? 0) * eye.sign + asymRot;
        eye.brow.setAttribute('transform', `translate(0, ${by.toFixed(2)}) rotate(${brot.toFixed(2)})`);
      }
    }

    // 嘴巴随 3D 转头连续跟进到前轮廓边沿（前半段跟随鼻梁中线，后半段直抵侧面轮廓线）
    const activeMouth = pose.suppressEyes
      ? (pose.mouthOverride ?? 'smile')
      : (pose.mouthOverride ?? expression.mouth ?? 'smile');
    const mouthPop = frame.mouthPop ?? 1;
    const bodyHalfRef = (rig.bodyHalfWidth ?? 45) * 0.942;
    const bodyInnerHalfW = bodyHalfRef * bodyWidthScale;
    const faceBaseX = facePivot.x + pose.face.x;
    if (this.nodes.mouthClipRect) {
      this.nodes.mouthClipRect.setAttribute('x', (-bodyInnerHalfW - faceBaseX).toFixed(2));
      this.nodes.mouthClipRect.setAttribute('width', Math.max(4, bodyInnerHalfW * 2).toFixed(2));
    }
    const mouthMidX = fwd * Math.min(11.4, bodyInnerHalfW * 0.36);
    const mouthEndX = fwd * Math.max(6.5, bodyInnerHalfW - 2.1);
    const mouthX = turn <= 0.5 ? lerp(0, mouthMidX, tFirst) : lerp(mouthMidX, mouthEndX, tSecond);
    const mouthScaleX = mouthPop * lerp(1, 0.68, turn);
    this.nodes.mouthGroup.setAttribute(
      'transform',
      `translate(${mouthX.toFixed(2)}, ${(rig.mouthY ?? 14.5).toFixed(1)}) scale(${mouthScaleX.toFixed(3)}, ${(2 - mouthPop).toFixed(3)})`
    );
    for (const [mName, mNode] of Object.entries(this.nodes.mouths)) {
      mNode.setAttribute('display', mName === activeMouth ? '' : 'none');
    }

    // 7. 骨骼/枢轴/物理节点调试叠加层
    if (this.nodes.debugLayer) {
      const showDbg = Boolean(frame.debugOverlay);
      this.nodes.debugLayer.setAttribute('display', showDbg ? '' : 'none');
      if (showDbg) {
        this._renderDebugOverlay(rig, pose, chains, bodyWidthScale);
      }
    }
  }

  _renderDebugOverlay(rig, pose, chains, bodyWidthScale = 1) {
    const pBody = { x: rig.bodyPivot.x + pose.body.x, y: rig.bodyPivot.y + pose.body.y };
    const legSpread = 1 - 0.92 * Math.pow(clamp(pose.turn ?? 0, 0, 1), 0.85);
    const pLegL = { x: pBody.x + rig.legLPivot.x * legSpread + pose.legL.x, y: pBody.y + rig.legLPivot.y + pose.legL.y };
    const pLegR = { x: pBody.x + rig.legRPivot.x * legSpread + pose.legR.x, y: pBody.y + rig.legRPivot.y + pose.legR.y };
    const pArmL = { x: pBody.x + rig.armLPivot.x * bodyWidthScale + pose.armL.x, y: pBody.y + rig.armLPivot.y + pose.armL.y };
    const pArmR = { x: pBody.x + rig.armRPivot.x * bodyWidthScale + pose.armR.x, y: pBody.y + rig.armRPivot.y + pose.armR.y };
    const pFace = { x: pBody.x + rig.facePivot.x + pose.face.x, y: pBody.y + rig.facePivot.y + pose.face.y };
    const pClip = { x: pBody.x + rig.clipPivot.x * bodyWidthScale, y: pBody.y + rig.clipPivot.y };

    const seg = (a, b) => `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} L ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
    const bonePath = [
      seg({ x: 0, y: 0 }, pBody),
      seg(pBody, pLegL),
      seg(pBody, pLegR),
      seg(pBody, pArmL),
      seg(pBody, pArmR),
      seg(pBody, pFace),
      seg(pBody, pClip),
    ].join(' ');
    this.nodes.dbgBones.setAttribute('d', bonePath);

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
      ['body', pBody.x, pBody.y, '#00a8e8'],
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
