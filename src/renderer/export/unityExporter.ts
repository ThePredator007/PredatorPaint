import { FillLayer, PredatorProject, SceneNode } from '@shared/types/scene';
import { computeChildrenBoxes } from './svgExporter';
import { renderNodeToCanvas, renderNodeToRasterDataUrl } from './rasterExporter';
import { wrapTextLines } from '../engine/sceneDrawList';
import { skinKey } from '../engine/uiKit';
import { Box, canvasFor, fitScreen, isScreen, resolveAnchors, Span } from '../engine/uiAnchors';
import { autoSlice, bleedOf, changesPicture, hasSkin, isBar, isInteractive, looksOf, planBar, splitBar, stateNode, unityColor } from './unityUiParts';
import { UNITY_UI_RUNTIME } from './unityUiRuntime';
import { fxFiles, fxSpec } from './unityUiFx';
import { ghostOf, isFxPart, isFxStage } from '../engine/uiFxNode';
import { inside } from '../engine/uiFxBuilder';

export interface UnitySpriteBakeTarget {
  nodeId: string;
  spriteFilename: string;
  width: number;
  height: number;
  nineSlice?: { left: number; bottom: number; right: number; top: number };
  /** The shape as it is drawn, without children, turn or opacity */
  node: SceneNode;
  /** Free pixels around the box for a glow */
  bleed: number;
  /** Only the outline of the shape, white: light of an effect ends there */
  shape?: boolean;
}

export interface UnityBundleExport {
  uxml: string;
  uss: string;
  uguiJson: string;
  editorScriptCs: string;
  spriteBakeTargets: UnitySpriteBakeTarget[];
  nineSliceManifest: Array<{
    nodeId: string;
    name: string;
    spriteFilename: string;
    width: number;
    height: number;
    spriteBorder: { left: number; bottom: number; right: number; top: number };
  }>;
}

function isVisuallyComplexNode(node: SceneNode): boolean {
  if (node.type === 'text' || node.type === 'group') return false;
  if (node.nineSlice?.enabled || hasSkin(node)) return true;
  if (node.type === 'path' || node.type === 'polygon' || node.type === 'star' || node.type === 'drawing' || node.type === 'speech-bubble' || node.type === 'pixel-sprite') {
    return true;
  }
  const activeFills = node.fills.filter((f) => f.enabled);
  if (activeFills.length > 1 || activeFills.some((f) => f.type !== 'solid')) return true;
  const activeStrokes = node.strokes.filter((s) => s.enabled && s.width > 0);
  if (activeStrokes.length > 1 || activeStrokes.some((s) => s.dashArray?.length)) return true;
  if (node.effects.some((e) => e.enabled)) return true;
  return false;
}

/** A uGUI Image is a plain rectangle, so round corners and borders need a picture as well. */
function needsUguiPicture(node: SceneNode): boolean {
  if (isVisuallyComplexNode(node)) return true;
  if (node.type === 'text' || node.type === 'group') return false;
  const round = Array.isArray(node.cornerRadius) ? node.cornerRadius.some((r) => r > 0) : node.cornerRadius > 0;
  return round || node.type === 'ellipse' || node.type === 'image' || node.strokes.some((s) => s.enabled && s.width > 0);
}

function mapUnityTextAlign(
  vAlign: 'top' | 'middle' | 'bottom' = 'middle',
  hAlign: 'left' | 'center' | 'right' = 'center'
): string {
  const vPrefix = vAlign === 'top' ? 'upper' : vAlign === 'bottom' ? 'lower' : 'middle';
  return `${vPrefix}-${hAlign}`;
}

/** Fonts loaded into the project travel along, when Unity can read them. */
const fontFile = (f: { family: string; dataUrl?: string; filePath?: string }) => {
  const kind = `${f.filePath ?? ''} ${f.dataUrl?.slice(0, 60) ?? ''}`.match(/\.(ttf|otf)\b|font\/(ttf|otf)|(truetype|opentype)/i);
  if (!f.dataUrl?.startsWith('data:') || !kind) return undefined;
  return `Fonts/${sanitizeFile(f.family)}.${/otf|opentype/i.test(kind[0]) ? 'otf' : 'ttf'}`;
};

/** Equal parts of a UI kit share one picture. */
const kitFile = (node: SceneNode, box: { width: number; height: number }, bleed: number, sliced: boolean) => {
  let h = 5381;
  for (const c of `${skinKey(node.skin!, box.width, box.height, 1)}|${bleed}|${sliced}`) h = (Math.imul(h, 33) ^ c.charCodeAt(0)) >>> 0;
  const { style, part, look = 'normal', icon } = node.skin!;
  return `sprites/kit_${sanitizeFile([style, icon ?? part, look].join('_'))}_${h.toString(36)}.png`;
};

/** Turn, size and opacity are on the Unity object already. */
const alone = (node: SceneNode, box?: { width: number; height: number }): SceneNode => ({
  ...node, ...(box ? { width: box.width, height: box.height } : {}),
  x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, skewX: 0, skewY: 0, opacity: 1, childIds: [], maskNodeId: undefined, autoLayout: undefined, visible: true, uiFx: undefined,
  // The look of a switched on tab is a picture of its own.
  ...(node.skin ? { skin: { ...node.skin, on: undefined }, states: undefined } : {}),
});

const span = (name: [string, string, string], a: Span, from: number, size: number, whole: number): string[] => {
  const after = whole - from - size;
  if (a.max > a.min) return [`${name[0]}: ${from}px;`, `${name[1]}: ${after}px;`];
  if (a.min === 1) return [`${name[1]}: ${after}px;`];
  if (a.min === 0) return [`${name[0]}: ${from}px;`];
  return [`${name[0]}: ${a.min * 100}%;`, `margin-${name[0]}: ${from - a.min * whole}px;`];
};

/** scale: pixels of the pictures per pixel of the design */
export function exportNodeToUnityBundle(rootNode: SceneNode, project: PredatorProject, scale = 1): UnityBundleExport {
  const screen = isScreen(rootNode);
  const ussBlocks: string[] = [];
  const nineSliceManifest: UnityBundleExport['nineSliceManifest'] = [];
  const spriteBakeTargets: UnitySpriteBakeTarget[] = [];

  const renderUxmlNode = (node: SceneNode, inAutoLayout: boolean, indent = '  ', parent?: SceneNode): string => {
    if (!node.visible || isFxPart(node) || isFxStage(node)) return '';
    const cls = `pp-${node.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
    const props: string[] = [];

    const hang = parent && !inAutoLayout ? resolveAnchors(node, node, parent, parent, project) : undefined;
    const wide = hang ? hang.x.max > hang.x.min : screen && !parent;
    const tall = hang ? hang.y.max > hang.y.min : screen && !parent;
    if (hang) {
      props.push(`position: absolute;`, ...span(['left', 'right', 'width'], hang.x, node.x, node.width, parent!.width), ...span(['top', 'bottom', 'height'], hang.y, node.y, node.height, parent!.height));
    }
    if (screen && !parent) {
      props.push(`width: 100%;`, `height: 100%;`);
    }
    if (inAutoLayout && node.sizingHorizontal === 'fill') {
      props.push(`width: 100%;`);
    } else if (!wide && (!inAutoLayout || node.sizingHorizontal === 'fixed')) {
      props.push(`width: ${node.width}px;`);
    }
    if (inAutoLayout && node.sizingVertical === 'fill') {
      props.push(`height: 100%;`);
    } else if (!tall && (!inAutoLayout || node.sizingVertical === 'fixed')) {
      props.push(`height: ${node.height}px;`);
    }

    if (node.opacity < 1) props.push(`opacity: ${node.opacity};`);

    // Per-corner border radii support
    if (Array.isArray(node.cornerRadius)) {
      const [tl, tr, br, bl] = node.cornerRadius;
      if (tl > 0) props.push(`border-top-left-radius: ${tl}px;`);
      if (tr > 0) props.push(`border-top-right-radius: ${tr}px;`);
      if (br > 0) props.push(`border-bottom-right-radius: ${br}px;`);
      if (bl > 0) props.push(`border-bottom-left-radius: ${bl}px;`);
    } else if (node.cornerRadius > 0) {
      props.push(`border-radius: ${node.cornerRadius}px;`);
    }

    const complex = isVisuallyComplexNode(node);
    const spriteFilename = hasSkin(node) ? kitFile(node, node, 0, false) : `sprites/${sanitizeFile(node.id)}.png`;

    if (complex) {
      const border = node.nineSlice?.enabled
        ? { left: node.nineSlice.left, bottom: node.nineSlice.bottom, right: node.nineSlice.right, top: node.nineSlice.top }
        : undefined;
      if (!spriteBakeTargets.some((b) => b.spriteFilename === spriteFilename)) spriteBakeTargets.push({
        nodeId: node.id,
        spriteFilename,
        width: node.width,
        height: node.height,
        nineSlice: border,
        node: alone(node),
        bleed: 0,
      });
      props.push(`background-image: url("${spriteFilename}");`);
      if (node.nineSlice?.enabled) {
        const ns = node.nineSlice;
        props.push(
          `-unity-slice-top: ${ns.top * scale};`,
          `-unity-slice-right: ${ns.right * scale};`,
          `-unity-slice-bottom: ${ns.bottom * scale};`,
          `-unity-slice-left: ${ns.left * scale};`,
          `-unity-slice-scale: ${1 / scale}px;`
        );
        nineSliceManifest.push({
          nodeId: node.id,
          name: node.name,
          spriteFilename,
          width: node.width,
          height: node.height,
          spriteBorder: border!,
        });
      }
    } else {
      const primaryFill = node.fills.find((f) => f.enabled);
      if (primaryFill && node.type !== 'text' && primaryFill.color) {
        props.push(`background-color: ${primaryFill.color};`);
      }
      const primaryStroke = node.strokes.find((s) => s.enabled && s.width > 0);
      if (primaryStroke) {
        props.push(`border-width: ${primaryStroke.width}px;`, `border-color: ${primaryStroke.color};`);
      }
    }

    if (node.autoLayout?.enabled) {
      const al = node.autoLayout;
      props.push(
        `flex-direction: ${al.direction === 'vertical' ? 'column' : 'row'};`,
        ...(al.direction === 'wrap' ? ['flex-wrap: wrap;'] : []),
        `padding-top: ${al.padding.top}px;`,
        `padding-right: ${al.padding.right}px;`,
        `padding-bottom: ${al.padding.bottom}px;`,
        `padding-left: ${al.padding.left}px;`,
        `justify-content: ${al.justifyContent === 'start' ? 'flex-start' : al.justifyContent === 'end' ? 'flex-end' : al.justifyContent};`,
        `align-items: ${al.alignItems === 'start' ? 'flex-start' : al.alignItems === 'end' ? 'flex-end' : al.alignItems};`
      );
    }

    if (node.type === 'text' && node.text) {
      const tx = node.text;
      const primaryFill = node.fills.find((f) => f.enabled);
      const tCol = primaryFill?.color ?? '#ffffff';
      props.push(
        `color: ${tCol};`,
        `font-size: ${tx.fontSize}px;`,
        `white-space: ${tx.wordWrap === false ? 'nowrap' : 'normal'};`,
        `-unity-font-style: ${tx.fontWeight >= 700 ? 'bold' : 'normal'};`,
        `-unity-text-align: ${mapUnityTextAlign(tx.verticalAlign, tx.textAlign)};`
      );
      if (tx.strokeColor && tx.strokeWidth) {
        props.push(`-unity-text-outline-width: ${tx.strokeWidth}px;`, `-unity-text-outline-color: ${tx.strokeColor};`);
      }
      if (tx.shadowColor) props.push(`text-shadow: ${tx.shadowOffsetX ?? 0}px ${tx.shadowOffsetY ?? 0}px ${tx.shadowBlur ?? 0}px ${tx.shadowColor};`);
      if (tx.letterSpacing) props.push(`letter-spacing: ${tx.letterSpacing}px;`);
    }

    if (node.transition) {
      props.push(`transition-property: scale, translate, opacity, background-color, border-color;`);
      props.push(`transition-duration: ${node.transition.durationMs}ms;`);
    }

    ussBlocks.push(`.${cls} {\n  ${props.join('\n  ')}\n}`);

    for (const { state, o } of looksOf(node)) {
      const sp: string[] = [];
      if (o.scale) sp.push(`scale: ${o.scale} ${o.scale};`);
      if (o.offsetX || o.offsetY) sp.push(`translate: ${o.offsetX ?? 0}px ${o.offsetY ?? 0}px;`);
      if (o.opacity !== undefined) sp.push(`opacity: ${o.opacity};`);
      if (o.textColor) sp.push(`color: ${o.textColor};`);
      const fill = o.fills?.find((f) => f.enabled);
      const col = fill?.type === 'solid' ? fill.color : fill?.stops?.[0]?.color;
      if (col && !complex) sp.push(`background-color: ${col};`);
      const pseudo = { hover: 'hover', pressed: 'active', disabled: 'disabled', focused: 'focus' }[state as 'hover'];
      if (sp.length && pseudo) ussBlocks.push(`.${cls}:${pseudo} {\n  ${sp.join('\n  ')}\n}`);
    }

    const safeName = escapeAttr(node.name);
    if (node.type === 'text' && node.text) {
      const labelText = escapeAttr(node.text.uppercase ? node.text.content.toUpperCase() : node.text.content);
      return `${indent}<ui:Label name="${safeName}" text="${labelText}" class="${cls}" />`;
    }

    const uxmlTag = node.componentTag === 'button' ? 'ui:Button' : 'ui:VisualElement';
    const childrenUxml = node.childIds
      .map((cid) => project.nodes[cid])
      .filter(Boolean)
      .map((c) => renderUxmlNode(c, Boolean(node.autoLayout?.enabled), indent + '  ', node))
      .join('\n');

    return childrenUxml
      ? `${indent}<${uxmlTag} name="${safeName}" class="${cls}">\n${childrenUxml}\n${indent}</${uxmlTag}>`
      : `${indent}<${uxmlTag} name="${safeName}" class="${cls}" />`;
  };

  /** A picture for uGUI: with room for the glow, at the size of the box. */
  const picture = (node: SceneNode, box: { width: number; height: number }, bleed: number, slice: ReturnType<typeof autoSlice>, suffix = '') => {
    const plain = !suffix && !bleed && box.width === node.width && box.height === node.height;
    const filename = hasSkin(node) ? kitFile(node, box, bleed, Boolean(slice)) : `sprites/${sanitizeFile(node.id)}${plain ? '' : `_ui${suffix}`}.png`;
    if (!spriteBakeTargets.some((b) => b.spriteFilename === filename)) {
      const border = slice && { left: slice.left + bleed, right: slice.right + bleed, top: slice.top + bleed, bottom: slice.bottom + bleed };
      spriteBakeTargets.push({ nodeId: node.id, spriteFilename: filename, width: box.width, height: box.height, nineSlice: border, node: alone(node, box), bleed });
    }
    return filename;
  };

  /** The shape of a part without its shadow, for the light that runs over it */
  const shapeOf = (node: SceneNode, box: Box, slice: ReturnType<typeof autoSlice>) => {
    if (node.type === 'group' || (node.type === 'frame' && !needsUguiPicture(node))) return '';
    const filename = (hasSkin(node) ? kitFile(node, box, 0, Boolean(slice)) : `sprites/${sanitizeFile(node.id)}_ui.png`).replace(/\.png$/, '_shape.png');
    if (!spriteBakeTargets.some((b) => b.spriteFilename === filename)) {
      spriteBakeTargets.push({ nodeId: node.id, spriteFilename: filename, width: box.width, height: box.height, nineSlice: slice, node: { ...alone(node, box), effects: [] }, bleed: 0, shape: true });
    }
    return filename;
  };

  const imageOf = (node: SceneNode, box: Box, bleed: number, slice: ReturnType<typeof autoSlice>, force = false, suffix = '') => {
    const complex = force || needsUguiPicture(node);
    const fill = node.fills.find((f) => f.enabled);
    return {
      spritePath: complex ? picture(node, box, bleed, slice, suffix) : '',
      color: complex ? '#ffffff' : fill ? unityColor(fill.color, fill.opacity) : '#00000000',
      imageType: complex && slice ? 'Sliced' : 'Simple',
      bleed: complex ? bleed : 0,
      nineSliceBorder: complex && slice ? { left: slice.left + bleed, bottom: slice.bottom + bleed, right: slice.right + bleed, top: slice.top + bleed } : null,
    };
  };

  const buildUguiHierarchy = (node: SceneNode, box: Box, parent?: { node: SceneNode; box: Box }): any => {
    const own = node;
    const boxes = computeChildrenBoxes({ ...node, width: box.width, height: box.height }, project);
    const hang = parent ? resolveAnchors(node, box, parent.node, parent.box, project) : screen ? { x: { min: 0, max: 1 }, y: { min: 0, max: 1 } } : { x: { min: 0.5, max: 0.5 }, y: { min: 0.5, max: 0.5 } };
    const grows = hang.x.max > hang.x.min || hang.y.max > hang.y.min;
    const looks = isInteractive(node) ? looksOf(node) : [];
    const hasImage = node.type !== 'text' && node.type !== 'group';
    const bleed = hasImage && (parent || !screen) ? bleedOf([node, ...looks.map(({ o }) => stateNode(node, o))]) : 0;
    // Kit parts always can be resized in Unity too.
    const slice = node.nineSlice?.enabled || hasSkin(node) || (parent && grows) ? autoSlice(node, box) : undefined;
    const drawn = hasImage && looks.some(({ o }) => changesPicture(o));
    const bar = isBar(node) ? planBar(node, box, boxes, project) : undefined;
    const barSlice = bar ? autoSlice(node, box) : undefined;

    let ghost = '';
    const children = node.childIds
      .map((cid) => {
        const child = project.nodes[cid];
        // Pages of tabs that are not open come along too.
        const page = child?.componentTag === 'tab-page';
        const cbox = boxes[cid] ?? (page ? { x: child.x, y: child.y, width: child.width, height: child.height } : undefined);
        if (!child || (child.visible === false && !page) || !cbox) return null;
        if (bar?.fillId !== cid) return buildUguiHierarchy(child, cbox, { node, box });
        // The filling is drawn as long as it gets when full.
        const full = bar.vertical ? { ...cbox, y: bar.after, height: box.height - bar.before - bar.after } : { ...cbox, x: bar.before, width: box.width - bar.before - bar.after };
        const made = buildUguiHierarchy(child, full, { node, box });
        const cut = bar.clip ? undefined : autoSlice(child, full);
        made.image = imageOf(child, full, bleedOf([child]), cut, bar.clip || needsUguiPicture(child), '_full');
        const melt = node.uiFx?.find((f) => f.kind === 'melt');
        // The same bleed as the filling, so that both lie on each other
        if (melt) ghost = picture({ ...ghostOf(child, melt), id: `${child.id}_ghost` }, full, bleedOf([child]), cut, '_ghost');
        return made;
      })
      .filter(Boolean);
    if (bar && !bar.fillId) {
      // Drawn as one shape: the filling lies on a dark track, the outline on top of both.
      const part = (name: string, shape: SceneNode, suffix: string) => ({
        ...blank(`${node.id}${suffix}`, name, node),
        rectTransform: rect({ x: 0, y: 0, width: box.width, height: box.height }, box, { x: { min: 0, max: 1 }, y: { min: 0, max: 1 } }, node, true),
        image: imageOf(shape, box, bleedOf([shape]), bar.clip ? undefined : barSlice, true, suffix),
      });
      const parts = splitBar(node, bar.clip);
      children.unshift(part('Fill', parts.fill, '_fill'), ...(parts.frame ? [part('Frame', parts.frame, '_frame')] : []));
      bar.fillId = `${node.id}_fill`;
      node = parts.track;
    }

    const image = hasImage ? imageOf(node, box, bar ? bleedOf([node]) : bleed, bar && !bar.clip ? barSlice : slice, drawn, bar ? '_track' : '') : null;
    return {
      ...blank(node.id, node.name, node),
      opacity: node.opacity ?? 1,
      clip: node.type === 'frame' && Boolean(node.clipContent) && children.length > 0,
      rectTransform: rect(box, parent?.box ?? box, hang, node),
      image,
      textMeshPro: node.text && node.type === 'text' ? textOf(node, box) : null,
      layoutGroup: node.autoLayout?.enabled ? node.autoLayout : null,
      interactiveStates: node.states ?? null,
      navigateToFrameId: node.navigateToFrameId ?? null,
      interactive: isInteractive(node),
      on: Boolean(node.skin?.on),
      seconds: (node.transition?.durationMs ?? 120) / 1000,
      easing: node.transition?.easing ?? 'ease-out',
      looks: looks.map(({ state, o }) => ({
        state,
        spritePath: hasImage && changesPicture(o) ? picture(stateNode(node, o), box, bleed, slice, `_${state}`) : '',
        scale: o.scale ?? 1,
        // the studio replaces the opacity, Unity multiplies it
        opacity: o.opacity === undefined ? 1 : Math.min(1, o.opacity / (node.opacity || 1)),
        x: o.offsetX ?? 0,
        y: -(o.offsetY ?? 0),
        recolorText: Boolean(o.textColor),
        textColor: unityColor(o.textColor),
      })),
      hasBar: Boolean(bar),
      bar: bar ?? null,
      fx: (own.uiFx ?? []).map((f) => fxSpec(f, own, box, ['shine', 'glow', 'cooldown', 'melt'].includes(f.kind) ? shapeOf(own, box, autoSlice(own, box)) : '', f.kind === 'melt' ? ghost : '')),
      children,
    };
  };

  const blank = (id: string, name: string, node: SceneNode) => ({
    id, name, nodeType: node.type as string, componentTag: node.componentTag ?? null, opacity: 1, clip: false, textMeshPro: null, layoutGroup: null, interactiveStates: null,
    navigateToFrameId: null, interactive: false, on: false, seconds: 0, easing: '', looks: [], hasBar: false, bar: null, fx: [], children: [],
  });

  const rect = (box: Box, whole: { width: number; height: number }, hang: { x: Span; y: Span }, node: SceneNode, inner = false) => {
    const [px, py] = inner ? [0.5, 0.5] : [node.pivotX ?? 0.5, node.pivotY ?? 0.5];
    return {
      // where the pivot sits, from the parent's top left corner, y up
      anchoredPosition: { x: box.x + px * box.width, y: -(box.y + py * box.height) },
      sizeDelta: { x: box.width, y: box.height },
      pivot: { x: px, y: 1 - py },
      rotationZ: inner ? 0 : -node.rotation || 0,
      scale: { x: inner ? 1 : (node.scaleX ?? 1), y: inner ? 1 : (node.scaleY ?? 1) },
      // Unity counts from the bottom
      anchorMin: { x: hang.x.min, y: 1 - hang.y.max },
      anchorMax: { x: hang.x.max, y: 1 - hang.y.min },
      offsetMin: { x: box.x - hang.x.min * whole.width, y: whole.height - box.y - box.height - (1 - hang.y.max) * whole.height },
      offsetMax: { x: box.x + box.width - hang.x.max * whole.width, y: whole.height - box.y - (1 - hang.y.min) * whole.height },
    };
  };

  const textOf = (node: SceneNode, box: Box) => {
    const tx = node.text!;
    const content = tx.uppercase ? tx.content.toUpperCase() : tx.content;
    const fill: FillLayer | undefined = node.fills.find((f) => f.enabled);
    const glow = node.effects.find((e) => e.enabled && (e.type === 'drop-shadow' || e.type === 'outer-glow'));
    const shadow = { color: tx.shadowColor ?? glow?.color, blur: tx.shadowBlur ?? glow?.blur ?? 0, x: tx.shadowOffsetX ?? glow?.x ?? 0, y: tx.shadowOffsetY ?? glow?.y ?? 0 };
    const stops = fill && fill.type !== 'solid' && fill.stops?.length ? [...fill.stops].sort((a, b) => a.offset - b.offset) : undefined;
    const turn = Math.sin((((fill?.angle ?? 180) - 90) * Math.PI) / 180);
    const [first, last] = stops ? [stops[0], stops[stops.length - 1]].map((s) => unityColor(s.color, (s.opacity ?? 1) * (fill!.opacity ?? 1))) : ['', ''];
    // Letters take a gradient only from top to bottom.
    const upright = Boolean(stops) && fill!.type === 'linear-gradient' && Math.abs(turn) > 0.7;
    return {
      text: content,
      fontFamily: tx.fontFamily,
      fontSize: tx.fontSize,
      fontWeight: tx.fontWeight,
      alignment: mapUnityTextAlign(tx.verticalAlign, tx.textAlign),
      color: upright ? '#ffffff' : stops ? first : unityColor(fill?.color, fill?.opacity ?? 1),
      gradient: upright,
      topColor: upright ? (turn > 0 ? first : last) : '',
      bottomColor: upright ? (turn > 0 ? last : first) : '',
      letterSpacing: tx.letterSpacing || 0,
      lineHeight: Math.max(tx.fontSize, tx.fontSize * (tx.lineHeight || 1.25)),
      oneLine: wrapTextLines(content, box.width, tx.fontSize, tx.letterSpacing, tx.wordWrap !== false, Boolean(node.skin)).length <= 1,
      outlineColor: tx.strokeColor && tx.strokeWidth ? unityColor(tx.strokeColor) : '',
      outlineWidth: tx.strokeColor ? (tx.strokeWidth ?? 0) : 0,
      shadowColor: shadow.color && (shadow.blur || shadow.x || shadow.y) ? unityColor(shadow.color) : '',
      shadowBlur: shadow.blur,
      shadowX: shadow.x,
      shadowY: shadow.y,
    };
  };

  const baseFile = sanitizeFile(rootNode.name);
  const uxmlBody = renderUxmlNode({ ...rootNode, x: 0, y: 0 }, true, '  ');
  const uxml = [
    `<ui:UXML xmlns:ui="UnityEngine.UIElements" xmlns:uie="UnityEditor.UIElements">`,
    `  <Style src="${baseFile}.uss" />`,
    uxmlBody,
    `</ui:UXML>`,
  ].join('\n');

  const uss = `/* Generated by PredatorPaint v3.0 Unity Exporter */\n\n${ussBlocks.join('\n\n')}\n`;
  const root = buildUguiHierarchy(rootNode, { x: 0, y: 0, width: rootNode.width, height: rootNode.height });
  // A button or a panel alone keeps the size it has on its screen.
  let top = rootNode;
  while (top.parentId && project.nodes[top.parentId]) top = project.nodes[top.parentId];
  const canvas = isScreen(top) ? { width: top.width, height: top.height } : { width: 1920, height: 1080 };
  // The importer reads this list: Unity's JsonUtility stops at ten levels and turns null into empty objects.
  const nodes: unknown[] = [];
  const flatten = (n: any, parent: number) => {
    const { children, layoutGroup, interactiveStates, ...own } = n;
    nodes.push({ ...own, parent, hasImage: Boolean(n.image), hasText: Boolean(n.textMeshPro) });
    const at = nodes.length - 1;
    for (const c of children) flatten(c, at);
  };
  flatten(root, -1);
  const uguiJson = JSON.stringify(
    {
      generator: 'PredatorPaint v3.0',
      unityMcpReady: true,
      canvasResolution: canvas,
      spriteScale: scale,
      isScreen: screen,
      fonts: (project.fonts ?? []).map((f) => ({ family: f.family, filePath: f.filePath ?? null, file: fontFile(f) ?? '' })),
      nineSliceSprites: nineSliceManifest,
      root,
      nodes,
    },
    null,
    2
  );

  const editorScriptCs = generateUnity6ImporterScript();
  return { uxml, uss, uguiJson, editorScriptCs, spriteBakeTargets, nineSliceManifest };
}

/** Displays the design is shown on for checking, as width / height. */
const DISPLAYS: Array<[string, number]> = [['16x9', 16 / 9], ['21x9', 21 / 9], ['phone', 19.5 / 9], ['tablet', 4 / 3]];

/** Everything the bundle folder holds besides the .uxml, .uss and .ugui.json: scripts, pictures, previews. */
export async function unityBundleFiles(bundle: UnityBundleExport, rootNode: SceneNode, project: PredatorProject, scale = 2) {
  const files: Array<{ filename: string; content?: string; base64DataUrl?: string }> = [{ filename: 'Editor/PredatorPaintImporter.cs', content: bundle.editorScriptCs }, ...UNITY_UI_RUNTIME, ...fxFiles(inside(project.nodes, rootNode.id, true))];
  for (const f of project.fonts ?? []) {
    const file = fontFile(f);
    if (file) files.push({ filename: file, base64DataUrl: f.dataUrl });
  }
  for (const { node, bleed, spriteFilename, shape: outline } of bundle.spriteBakeTargets) {
    // Drawn inside an empty box that leaves room for the glow
    const id = 'unity-bake';
    const shape = { ...node, x: bleed, y: bleed, parentId: id };
    const holder: SceneNode = {
      ...node, id, name: id, type: 'group', childIds: [node.id], width: node.width + 2 * bleed, height: node.height + 2 * bleed, fills: [], strokes: [], effects: [],
      cornerRadius: 0, blendMode: 'normal', skin: undefined, uiFx: undefined, text: undefined, states: undefined, motions: undefined, isMask: undefined, clipContent: false,
    };
    const canvas = await renderNodeToCanvas(holder, { ...project, nodes: { ...project.nodes, [node.id]: { ...shape, isMask: undefined }, [id]: holder } }, scale, undefined, { bakeCamera: false, scaleEffects: true });
    if (outline) {
      const ctx = canvas.getContext('2d')!;
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < img.data.length; i += 4) img.data.set([255, 255, 255, img.data[i + 3] >= 128 ? 255 : 0], i);
      ctx.putImageData(img, 0, 0);
    }
    const png = canvas.toDataURL('image/png');
    files.push({ filename: spriteFilename, base64DataUrl: png });
  }
  if (isScreen(rootNode)) {
    const tall = rootNode.height > rootNode.width;
    for (const [name, aspect] of DISPLAYS) {
      const size = canvasFor(rootNode, tall ? 1 / aspect : aspect);
      const seen = fitScreen(rootNode, project, size.width, size.height);
      files.push({ filename: `previews/${name}.png`, base64DataUrl: await renderNodeToRasterDataUrl(seen.root, seen.project, 'png', 1, undefined, { bakeCamera: false }) });
    }
  }
  return files;
}

function generateUnity6ImporterScript(): string {
  return `// Auto-generated by PredatorPaint v3.0 — Drop inside any Unity 6 Assets/**/Editor/ folder!
#if UNITY_EDITOR
using System;
using System.IO;
using System.Collections.Generic;
using UnityEditor;
using UnityEngine;
using UnityEngine.UI;
using UnityEngine.TextCore.LowLevel;
using TMPro;

namespace PredatorPaint.UnityBridge
{
    [Serializable] public class Vec2 { public float x; public float y; }
    [Serializable] public class Size { public float width; public float height; }
    [Serializable] public class SliceBorder { public float left; public float bottom; public float right; public float top; }
    [Serializable] public class RectSpec { public Vec2 sizeDelta, pivot, scale, anchorMin, anchorMax, offsetMin, offsetMax; public float rotationZ; }
    [Serializable] public class ImageSpec { public string spritePath; public string color; public string imageType; public SliceBorder nineSliceBorder; public float bleed; }
    [Serializable] public class TmpSpec { public string text; public string fontFamily; public float fontSize; public int fontWeight; public string alignment; public string color, topColor, bottomColor, outlineColor, shadowColor; public bool gradient, oneLine; public float letterSpacing, lineHeight, outlineWidth, shadowBlur, shadowX, shadowY; }
    [Serializable] public class LookSpec { public string state, spritePath, textColor; public float scale, opacity, x, y; public bool recolorText; }
    [Serializable] public class BarSpec { public string fillId, labelId; public bool vertical, clip; public float value, before, after, least; }
    [Serializable] public class FxSpec { public string kind, way, pictures, color, edge, shape, ghost, map; public int flavor; public bool hard; public float soft, clean, delay, every, seconds, strength, fromX, fromY; }
    [Serializable] public class NodeSpec { public string id; public string name; public string componentTag; public RectSpec rectTransform; public ImageSpec image; public TmpSpec textMeshPro; public float opacity; public int parent; public bool hasImage, hasText, clip, interactive, on, hasBar; public float seconds; public string easing; public List<LookSpec> looks; public BarSpec bar; public List<FxSpec> fx; }
    [Serializable] public class FontSpec { public string family, file; }
    [Serializable] public class BundleManifest { public List<FontSpec> fonts; public Size canvasResolution; public float spriteScale; public bool isScreen; public List<NodeSpec> nodes; }

    public static class PredatorPaintImporter
    {
        [MenuItem("Tools/PredatorPaint/Import uGUI Prefab from .ugui.json")]
        public static void ImportSelectedUguiBundle()
        {
            string jsonPath = EditorUtility.OpenFilePanel("Select PredatorPaint .ugui.json", Application.dataPath, "json");
            if (!string.IsNullOrEmpty(jsonPath)) Import(jsonPath);
        }

        /// Same without the file dialog; the full path of a .ugui.json inside Assets.
        public static void Import(string jsonPath)
        {
            jsonPath = Path.GetFullPath(jsonPath);
            if (!jsonPath.Replace("\\\\", "/").StartsWith(Application.dataPath + "/"))
            {
                Debug.LogError("[PredatorPaint] Copy the exported folder into Assets first: " + jsonPath);
                return;
            }
            string bundleDir = Path.GetDirectoryName(jsonPath);
            string relDir = "Assets" + bundleDir.Replace("\\\\", "/").Substring(Application.dataPath.Length);
            BundleManifest manifest = JsonUtility.FromJson<BundleManifest>(File.ReadAllText(jsonPath));

            if (manifest.nodes.Exists(n => n.hasText) && Resources.Load<TMP_Settings>("TMP Settings") == null)
            {
                Debug.LogError("[PredatorPaint] The text needs its fonts first: Window > TextMeshPro > Import TMP Essential Resources, then import again.");
                return;
            }

            foreach (var f in manifest.fonts)
                if (!string.IsNullOrEmpty(f.file) && FindMatchingTmpFont(f.family) == null)
                    MakeFont(AssetDatabase.LoadAssetAtPath<Font>(relDir + "/" + f.file), 90, 9, Folder(relDir) + "/" + Safe(f.family) + " SDF.asset", null);

            // 1. Pictures become sprites, with their 9-slice borders
            float px = manifest.spriteScale > 0 ? manifest.spriteScale : 1;
            foreach (var n in manifest.nodes)
            {
                if (!n.hasImage) continue;
                Sprite(relDir, n.image.spritePath, n.image, px);
                foreach (var look in n.looks) Sprite(relDir, look.spritePath, n.image, px);
            }
            foreach (var n in manifest.nodes) if (n.fx != null) foreach (var fx in n.fx) FxPictures(manifest, relDir, n, fx, px);

            // 2. A canvas that scales with the display. It never gets smaller than the design, so nothing overlaps:
            //    wide displays get more room at the sides, tall ones above and below.
            string title = manifest.nodes[0].name;
            var canvas = new GameObject(title, typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
            canvas.GetComponent<Canvas>().renderMode = RenderMode.ScreenSpaceOverlay;
            var scaler = canvas.GetComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(manifest.canvasResolution.width, manifest.canvasResolution.height);
            scaler.screenMatchMode = CanvasScaler.ScreenMatchMode.Expand;
            var made = new List<Made>();
            foreach (var n in manifest.nodes) made.Add(BuildNode(n, n.parent < 0 ? canvas.transform : made[n.parent].inside, relDir));
            for (int i = 0; i < made.Count; i++) 
            {
                if (manifest.nodes[i].hasBar) BuildBar(manifest, made, i);
                var toggle = made[i].rt.GetComponent<PredatorToggle>();
                if (toggle != null) BuildToggle(manifest, made, i, toggle);
            }
            for (int i = 0; i < made.Count; i++) BuildFx(manifest, made, i, relDir);
            if (manifest.isScreen) made[0].rt.gameObject.AddComponent<PredatorSafeArea>();

            string prefabPath = relDir + "/" + string.Join("_", title.Split(Path.GetInvalidFileNameChars())).Replace(" ", "_") + ".prefab";
            PrefabUtility.SaveAsPrefabAsset(canvas, prefabPath);
            UnityEngine.Object.DestroyImmediate(canvas);
            AssetDatabase.Refresh();
            Debug.Log("[PredatorPaint] Created Unity 6 uGUI Prefab: " + prefabPath);
        }

        class Made { public RectTransform rt; public Transform inside; public Image art; }

        static void Sprite(string relDir, string file, ImageSpec spec, float px)
        {
            if (string.IsNullOrEmpty(file)) return;
            var ti = AssetImporter.GetAtPath(relDir + "/" + file) as TextureImporter;
            if (ti == null) { Debug.LogWarning("[PredatorPaint] Missing picture: " + file); return; }
            ti.textureType = TextureImporterType.Sprite;
            ti.spriteImportMode = SpriteImportMode.Single;
            ti.spritePixelsPerUnit = 100 * px; // sharp on large displays, borders keep the size of the design
            ti.mipmapEnabled = false;
            ti.alphaIsTransparency = true;
            ti.npotScale = TextureImporterNPOTScale.None;
            ti.textureCompression = TextureImporterCompression.CompressedHQ;
            ti.GetSourceTextureWidthAndHeight(out int w, out int h);
            ti.maxTextureSize = Mathf.Clamp(Mathf.NextPowerOfTwo(Mathf.Max(w, h)), 32, 8192);
            var s = new TextureImporterSettings();
            ti.ReadTextureSettings(s);
            s.spriteMeshType = SpriteMeshType.FullRect;
            ti.SetTextureSettings(s);
            var b = spec.nineSliceBorder;
            ti.spriteBorder = spec.imageType == "Sliced" ? new Vector4(b.left, b.bottom, b.right, b.top) * px : Vector4.zero;
            ti.SaveAndReimport();
        }

        static Sprite Load(string relDir, string file)
        {
            return string.IsNullOrEmpty(file) ? null : AssetDatabase.LoadAssetAtPath<Sprite>(relDir + "/" + file);
        }

        static RectTransform Inner(string name, RectTransform parent, float grow)
        {
            var rt = (RectTransform)new GameObject(name, typeof(RectTransform)).transform;
            rt.SetParent(parent, false);
            rt.anchorMin = Vector2.zero; rt.anchorMax = Vector2.one;
            rt.offsetMin = Vector2.one * -grow; rt.offsetMax = Vector2.one * grow;
            return rt;
        }

        static Color Col(string s) { return ColorUtility.TryParseHtmlString(s, out Color c) ? c : Color.white; }

        static Made BuildNode(NodeSpec spec, Transform parent, string relDir)
        {
            var go = new GameObject(spec.name, typeof(RectTransform));
            var rt = go.GetComponent<RectTransform>();
            rt.SetParent(parent, false);
            var r = spec.rectTransform;
            rt.pivot = new Vector2(r.pivot.x, r.pivot.y);
            rt.anchorMin = new Vector2(r.anchorMin.x, r.anchorMin.y);
            rt.anchorMax = new Vector2(r.anchorMax.x, r.anchorMax.y);
            rt.offsetMin = new Vector2(r.offsetMin.x, r.offsetMin.y);
            rt.offsetMax = new Vector2(r.offsetMax.x, r.offsetMax.y);
            rt.localEulerAngles = new Vector3(0, 0, r.rotationZ);
            rt.localScale = new Vector3(r.scale.x, r.scale.y, 1);
            var made = new Made { rt = rt, inside = rt };

            if (spec.opacity < 1 || spec.looks.Count > 0) go.AddComponent<CanvasGroup>().alpha = spec.opacity;
            if (spec.hasImage)
            {
                // A glow reaches past the box, so its picture is a larger child.
                float bleed = spec.image.bleed;
                var img = (bleed > 0 ? Inner("Picture", rt, bleed).gameObject : go).AddComponent<Image>();
                img.sprite = Load(relDir, spec.image.spritePath);
                if (spec.image.imageType == "Sliced") img.type = Image.Type.Sliced;
                img.color = Col(spec.image.color);
                img.raycastTarget = spec.interactive;
                img.raycastPadding = Vector4.one * bleed;
                made.art = img;
                if (spec.componentTag == "dim") img.raycastTarget = true; // nothing behind a window can be clicked
                if (spec.componentTag == "cover")
                {
                    // Fills every display without being squeezed
                    var fit = go.AddComponent<AspectRatioFitter>();
                    fit.aspectRatio = r.sizeDelta.x / r.sizeDelta.y;
                    fit.aspectMode = AspectRatioFitter.AspectMode.EnvelopeParent;
                }
            }
            if (spec.clip)
            {
                if (spec.hasImage && spec.image.bleed > 0) made.inside = Inner("Content", rt, 0);
                made.inside.gameObject.AddComponent<RectMask2D>();
            }
            if (spec.hasText) BuildText(go, spec.textMeshPro, relDir, spec.interactive);
            if (spec.interactive)
            {
                if (made.art == null && !spec.hasText)
                {
                    made.art = go.AddComponent<Image>(); // a group has nothing that could be clicked
                    made.art.color = Color.clear;
                }
                bool toggles = spec.componentTag == "tab" || spec.componentTag == "toggle" || spec.componentTag == "checkbox";
                var button = toggles ? go.AddComponent<PredatorToggle>() : go.AddComponent<PredatorButton>();
                button.targetGraphic = made.art != null ? made.art : go.GetComponent<Graphic>();
                button.art = made.art;
                button.group = go.GetComponent<CanvasGroup>();
                button.seconds = spec.seconds;
                button.easing = spec.easing;
                if (spec.looks.Count > 0) button.transition = Selectable.Transition.None;
                button.looks = spec.looks.ConvertAll(l => new PredatorButton.Look
                {
                    state = l.state, picture = Load(relDir, l.spritePath), scale = l.scale, opacity = l.opacity, move = new Vector2(l.x, l.y), recolorText = l.recolorText, textColor = Col(l.textColor),
                }).ToArray();
            }
            return made;
        }

        static void BuildBar(BundleManifest manifest, List<Made> made, int at)
        {
            var spec = manifest.nodes[at].bar;
            int fill = manifest.nodes.FindIndex(n => n.id == spec.fillId);
            if (fill < 0) return;
            var bar = made[at].rt.gameObject.AddComponent<PredatorBar>();
            bar.fill = made[fill].rt;
            bar.art = made[fill].art;
            bar.vertical = spec.vertical;
            bar.clip = spec.clip;
            bar.before = spec.before;
            bar.after = spec.after;
            bar.least = spec.least;
            bar.bleed = manifest.nodes[fill].image.bleed;
            if (spec.clip)
            {
                bar.art.type = Image.Type.Filled;
                bar.art.fillMethod = spec.vertical ? Image.FillMethod.Vertical : Image.FillMethod.Horizontal;
                bar.art.fillOrigin = 0;
            }
            int label = string.IsNullOrEmpty(spec.labelId) ? -1 : manifest.nodes.FindIndex(n => n.id == spec.labelId);
            if (label >= 0) bar.label = made[label].rt.GetComponent<TMP_Text>();
            var so = new SerializedObject(bar);
            so.FindProperty("value").floatValue = spec.value;
            so.ApplyModifiedPropertiesWithoutUndo();
            bar.Draw(spec.value);
            if (manifest.nodes[at].componentTag != "slider") return;
            var slider = made[at].rt.gameObject.AddComponent<PredatorSlider>();
            slider.transition = Selectable.Transition.None;
            slider.bar = bar;
            slider.targetGraphic = made[at].art;
            if (made[at].art != null)
            {
                made[at].art.raycastTarget = true; // easy to grab: a little higher than it looks
                made[at].art.raycastPadding = Vector4.one * Mathf.Max(0, manifest.nodes[at].image.bleed - 10);
            }
            int knob = manifest.nodes.FindIndex(n => n.parent == at && n.componentTag == "knob");
            if (knob >= 0) slider.knob = made[knob].rt;
            slider.Place();
        }

        static void FxPictures(BundleManifest manifest, string relDir, NodeSpec n, FxSpec fx, float px)
        {
            var flat = new ImageSpec { imageType = n.hasImage && n.image.imageType == "Sliced" ? "Sliced" : "Simple", nineSliceBorder = new SliceBorder() };
            if (flat.imageType == "Sliced")
            {
                float b = n.image.bleed; // the shape has no room for a glow around it
                var s = n.image.nineSliceBorder;
                flat.nineSliceBorder = new SliceBorder { left = s.left - b, right = s.right - b, top = s.top - b, bottom = s.bottom - b };
            }
            Sprite(relDir, fx.shape, flat, px);
            int fill = fx.kind == "melt" && n.hasBar ? manifest.nodes.FindIndex(x => x.id == n.bar.fillId) : -1;
            if (fill >= 0) Sprite(relDir, fx.ghost, manifest.nodes[fill].image, px);
            Plain(relDir, fx.pictures, true);
            Plain(relDir, fx.map, false);
        }

        static void Plain(string relDir, string file, bool picture)
        {
            if (string.IsNullOrEmpty(file)) return;
            var ti = AssetImporter.GetAtPath(relDir + "/" + file) as TextureImporter;
            if (ti == null) { Debug.LogWarning("[PredatorPaint] Missing picture: " + file); return; }
            ti.textureType = TextureImporterType.Default;
            ti.sRGBTexture = picture;
            ti.alphaIsTransparency = picture;
            ti.mipmapEnabled = picture; // sparks are drawn much smaller than their picture
            ti.wrapMode = TextureWrapMode.Clamp;
            ti.npotScale = TextureImporterNPOTScale.None;
            ti.textureCompression = picture ? TextureImporterCompression.CompressedHQ : TextureImporterCompression.Uncompressed;
            ti.SaveAndReimport();
        }

        static PredatorFx.Kit KitOf(string relDir, FxSpec fx)
        {
            string path = relDir + "/Fx/PredatorUiLight.mat";
            var light = AssetDatabase.LoadAssetAtPath<Material>(path);
            if (light == null)
            {
                light = new Material(AssetDatabase.LoadAssetAtPath<Shader>(relDir + "/Fx/PredatorUiLight.shader"));
                AssetDatabase.CreateAsset(light, path);
            }
            return new PredatorFx.Kit { pictures = AssetDatabase.LoadAssetAtPath<Texture2D>(relDir + "/" + fx.pictures), light = light, flavor = fx.flavor, color = Col(fx.color), shape = Load(relDir, fx.shape) };
        }

        static GameObject Tagged(BundleManifest manifest, List<Made> made, int at, string tag)
        {
            int i = manifest.nodes.FindIndex(n => n.parent == at && n.componentTag == tag);
            return i < 0 ? null : made[i].rt.gameObject;
        }

        static void BuildFx(BundleManifest manifest, List<Made> made, int at, string relDir)
        {
            var spec = manifest.nodes[at];
            if (spec.fx == null) return;
            var rt = made[at].rt;
            var go = rt.gameObject;
            foreach (var fx in spec.fx)
            {
                var kit = KitOf(relDir, fx);
                if (fx.kind == "shine" || fx.kind == "glow")
                {
                    var glint = go.AddComponent<PredatorGlint>();
                    glint.kind = fx.kind; glint.every = fx.every; glint.seconds = fx.seconds; glint.delay = fx.delay; glint.strength = fx.strength; glint.kit = kit;
                }
                else if (fx.kind == "melt")
                {
                    var bar = go.GetComponent<PredatorBar>();
                    if (bar == null || bar.art == null) continue;
                    var ghost = UnityEngine.Object.Instantiate(bar.fill.gameObject, bar.fill.parent);
                    ghost.name = "Lost Part";
                    ghost.transform.SetSiblingIndex(bar.fill.GetSiblingIndex());
                    bar.ghost = (RectTransform)ghost.transform;
                    bar.ghostArt = ghost.GetComponentInChildren<Image>(true);
                    var picture = Load(relDir, fx.ghost);
                    if (picture != null) bar.ghostArt.sprite = picture;
                    bar.ghostArt.enabled = false;
                    bar.melts = true;
                    bar.melt = fx.seconds;
                    bar.kit = kit;
                }
                else if (fx.kind == "cooldown")
                {
                    var clock = go.AddComponent<PredatorCooldown>();
                    clock.seconds = fx.seconds;
                    clock.kit = kit;
                    var label = Tagged(manifest, made, at, "cooldown-number");
                    if (label != null) { clock.label = label.GetComponent<TMP_Text>(); label.SetActive(false); }
                }
                else if (fx.kind == "damage")
                {
                    var numbers = go.AddComponent<PredatorDamageNumbers>();
                    numbers.kit = kit;
                    var tags = new[] { "number-hit", "number-crit", "number-heal", "number-miss" };
                    for (int i = 0; i < 4; i++)
                    {
                        var look = Tagged(manifest, made, at, tags[i]);
                        if (look == null) continue;
                        numbers.looks[i] = look.GetComponent<TMP_Text>();
                        look.SetActive(false);
                    }
                }
                else if (fx.kind == "transition")
                {
                    if (made[at].art != null) UnityEngine.Object.DestroyImmediate(made[at].art);
                    var veil = go.AddComponent<PredatorTransition>();
                    veil.veil = AssetDatabase.LoadAssetAtPath<Shader>(relDir + "/Fx/PredatorUiVeil.shader");
                    veil.texture = string.IsNullOrEmpty(fx.map) ? null : AssetDatabase.LoadAssetAtPath<Texture2D>(relDir + "/" + fx.map);
                    veil.onlyFade = veil.texture == null;
                    veil.veilColor = Col(fx.color); veil.edgeColor = Col(fx.edge);
                    veil.soft = fx.soft; veil.clean = fx.clean; veil.hardEdge = fx.hard; veil.seconds = fx.seconds;
                    veil.raycastTarget = false;
                }
                else if (fx.kind == "reveal")
                {
                    // Around the part, so that a button can still grow under the mouse while it stands on its own place
                    int index = rt.GetSiblingIndex();
                    var outer = Inner(spec.name + " (Reveal)", (RectTransform)rt.parent, 0);
                    outer.SetSiblingIndex(index);
                    outer.pivot = rt.pivot; outer.anchorMin = rt.anchorMin; outer.anchorMax = rt.anchorMax; outer.offsetMin = rt.offsetMin; outer.offsetMax = rt.offsetMax;
                    var pose = Inner("Pose", outer, 0);
                    pose.pivot = rt.pivot;
                    pose.offsetMin = pose.offsetMax = Vector2.zero;
                    rt.SetParent(pose, false);
                    rt.anchorMin = Vector2.zero; rt.anchorMax = Vector2.one; rt.offsetMin = rt.offsetMax = Vector2.zero;
                    var reveal = outer.gameObject.AddComponent<PredatorReveal>();
                    reveal.way = fx.way; reveal.delay = fx.delay; reveal.seconds = fx.seconds; reveal.strength = fx.strength; reveal.from = new Vector2(fx.fromX, fx.fromY); reveal.kit = kit;
                    reveal.pose = pose;
                    reveal.group = pose.gameObject.AddComponent<CanvasGroup>();
                    if (fx.way == "count") reveal.number = go.GetComponent<TMP_Text>();
                    if (fx.way == "chest") { reveal.closed = Tagged(manifest, made, at, "chest-closed"); reveal.open = Tagged(manifest, made, at, "chest-open"); if (reveal.closed != null) reveal.closed.SetActive(false); }
                }
            }
        }

        static void BuildToggle(BundleManifest manifest, List<Made> made, int at, PredatorToggle toggle)
        {
            var spec = manifest.nodes[at];
            toggle.oneOfMany = spec.componentTag == "tab";
            if (toggle.oneOfMany)
            {
                // The third tab opens the third page beside the tabs.
                int nth = manifest.nodes.FindAll(n => n.parent == spec.parent && n.componentTag == "tab").IndexOf(spec);
                int around = manifest.nodes[spec.parent].parent;
                var pages = manifest.nodes.FindAll(n => n.parent == around && n.componentTag == "tab-page");
                if (nth < pages.Count)
                {
                    toggle.page = made[manifest.nodes.IndexOf(pages[nth])].rt.gameObject;
                    toggle.page.SetActive(spec.on);
                }
            }
            var marks = new List<GameObject>();
            for (int i = at + 1; i < manifest.nodes.Count; i++)
            {
                if (manifest.nodes[i].parent != at) continue;
                if (manifest.nodes[i].componentTag == "check-mark") marks.Add(made[i].rt.gameObject);
                if (manifest.nodes[i].componentTag == "knob") toggle.knob = made[i].rt;
            }
            toggle.marks = marks.ToArray();
            toggle.rest = toggle.art != null ? toggle.art.sprite : null;
            var so = new SerializedObject(toggle);
            so.FindProperty("on").boolValue = spec.on;
            so.ApplyModifiedPropertiesWithoutUndo();
            toggle.Place(spec.on ? 1 : 0);
            // The prefab also looks switched on in the editor.
            var look = Array.Find(toggle.looks, l => l.state == "on");
            if (spec.on && look != null && look.picture != null) toggle.art.sprite = look.picture;
        }

        static void BuildText(GameObject go, TmpSpec t, string relDir, bool clickable)
        {
            var tmp = go.AddComponent<TextMeshProUGUI>();
            TMP_FontAsset fontAsset = FindMatchingTmpFont(t.fontFamily);
            if (fontAsset != null) tmp.font = fontAsset;
            tmp.text = t.text;
            tmp.fontSize = t.fontSize;
            if (t.fontWeight >= 700) tmp.fontStyle = FontStyles.Bold;
            string al = t.alignment;
            tmp.horizontalAlignment = al.EndsWith("left") ? HorizontalAlignmentOptions.Left : al.EndsWith("right") ? HorizontalAlignmentOptions.Right : HorizontalAlignmentOptions.Center;
            tmp.verticalAlignment = al.StartsWith("upper") ? VerticalAlignmentOptions.Top : al.StartsWith("lower") ? VerticalAlignmentOptions.Bottom : VerticalAlignmentOptions.Middle;
            tmp.raycastTarget = clickable;
            tmp.color = Col(t.color);
            if (t.gradient)
            {
                tmp.enableVertexGradient = true;
                tmp.colorGradient = new VertexGradient(Col(t.topColor), Col(t.topColor), Col(t.bottomColor), Col(t.bottomColor));
            }
            // Unity also moves bold letters apart; the design does not.
            tmp.characterSpacing = t.letterSpacing / t.fontSize * 100 - (t.fontWeight >= 700 ? tmp.font.boldSpacing : 0);
            var face = tmp.font.faceInfo;
            tmp.lineSpacing = (t.lineHeight / t.fontSize - face.lineHeight / face.pointSize) * 100;
            // The font of the game may run wider than the one in the design: a single line stays a single line.
            if (t.oneLine) tmp.textWrappingMode = TextWrappingModes.NoWrap;
            Decorate(tmp, t, relDir);
        }

        /// Outline and shadow as a material of the text. Both live in the free space around the letters of the font
        /// texture; when that is too narrow, a copy of the font with more space is made.
        static void Decorate(TextMeshProUGUI tmp, TmpSpec t, string relDir)
        {
            float line = string.IsNullOrEmpty(t.outlineColor) ? 0 : t.outlineWidth;
            bool shadow = !string.IsNullOrEmpty(t.shadowColor);
            if (line <= 0 && !shadow) return;
            float away = Mathf.Max(Mathf.Abs(t.shadowX), Mathf.Abs(t.shadowY));
            float reach = Mathf.Max(line * 1.5f, shadow ? away + line + t.shadowBlur * 0.64f : 0) / t.fontSize; // in letter heights
            var font = tmp.font;
            if (reach * font.faceInfo.pointSize > font.atlasPadding * 0.75f)
            {
                var roomy = RoomyFont(font, reach, relDir, t.text);
                if (roomy != null) tmp.font = font = roomy;
            }
            float pad = font.atlasPadding, spread = pad + 1;
            float unit = font.faceInfo.pointSize / t.fontSize / pad; // one pixel of the design, in the units of the shader
            var shader = Shader.Find("TextMeshPro/Distance Field");
            var mat = new Material(font.material);
            if (shader != null) mat.shader = shader;
            mat.SetFloat("_GradientScale", spread);
            // Unity puts the outline half inside the letter; growing the letter by that half moves it outside.
            float wide = Mathf.Min(line / 2 * unit * spread / pad, 0.4f);
            if (wide > 0)
            {
                mat.EnableKeyword("OUTLINE_ON");
                mat.SetColor("_OutlineColor", Col(t.outlineColor));
                mat.SetFloat("_OutlineWidth", wide);
                mat.SetFloat("_FaceDilate", wide);
            }
            if (shadow)
            {
                mat.EnableKeyword("UNDERLAY_ON");
                mat.SetColor("_UnderlayColor", Col(t.shadowColor));
                float k = Mathf.Min(1, 0.95f / Mathf.Max(0.01f, (away + line + t.shadowBlur * 0.64f) * unit));
                mat.SetFloat("_UnderlayOffsetX", t.shadowX * unit * k);
                mat.SetFloat("_UnderlayOffsetY", -t.shadowY * unit * k);
                mat.SetFloat("_UnderlayDilate", line / 2 * unit * k); // the grown letter brings the other half
                mat.SetFloat("_UnderlaySoftness", t.shadowBlur * 0.64f * unit * k);
            }
            ShaderUtilities.GetShaderPropertyIDs();
            ShaderUtilities.UpdateShaderRatios(mat);
            string look = string.Join("_", t.outlineColor, line, t.shadowColor, t.shadowX, t.shadowY, t.shadowBlur, t.fontSize);
            string path = Folder(relDir) + "/" + Safe(font.name + " " + Hash128.Compute(look).ToString().Substring(0, 8)) + ".mat";
            var old = AssetDatabase.LoadAssetAtPath<Material>(path);
            if (old != null)
            {
                old.shader = mat.shader;
                old.CopyPropertiesFromMaterial(mat);
                EditorUtility.SetDirty(old);
                mat = old;
            }
            else AssetDatabase.CreateAsset(mat, path);
            tmp.fontSharedMaterial = mat;
            tmp.extraPadding = true;
        }

        static string Folder(string relDir)
        {
            if (!AssetDatabase.IsValidFolder(relDir + "/Fonts")) AssetDatabase.CreateFolder(relDir, "Fonts");
            return relDir + "/Fonts";
        }

        static string Safe(string s) { return string.Join("_", s.Split(Path.GetInvalidFileNameChars())).Replace(" ", "_"); }

        static TMP_FontAsset MakeFont(Font source, int size, int pad, string path, TMP_FontAsset fallback)
        {
            if (source == null) return null;
            var made = TMP_FontAsset.CreateFontAsset(source, size, pad, GlyphRenderMode.SDFAA, 2048, 2048, AtlasPopulationMode.Dynamic, true);
            if (made == null) return null;
            AssetDatabase.CreateAsset(made, path);
            // How bold "bold" gets grows with the free space around the letters; keep it as in Unity's own fonts.
            made.boldStyle = 0.75f * (9f / 90) / ((float)pad / size);
            made.material.SetFloat("_WeightBold", made.boldStyle);
            made.material.name = made.name + " Material";
            made.atlasTexture.name = made.name + " Atlas";
            AssetDatabase.AddObjectToAsset(made.material, made);
            AssetDatabase.AddObjectToAsset(made.atlasTexture, made);
            if (fallback != null) made.fallbackFontAssetTable = new List<TMP_FontAsset> { fallback };
            EditorUtility.SetDirty(made);
            AssetDatabase.SaveAssets();
            return made;
        }

        static TMP_FontAsset RoomyFont(TMP_FontAsset font, float reach, string relDir, string text)
        {
            const int size = 64;
            int pad = reach * size * 1.4f <= 12 ? 12 : reach * size * 1.4f <= 24 ? 24 : 40;
            string path = Folder(relDir) + "/" + Safe(font.name) + "_wide" + pad + ".asset";
            var made = AssetDatabase.LoadAssetAtPath<TMP_FontAsset>(path);
            if (made == null)
            {
                var source = font.sourceFontFile;
                if (source == null) source = AssetDatabase.LoadAssetAtPath<Font>(AssetDatabase.GUIDToAssetPath(font.creationSettings.sourceFontFileGUID));
                if (source == null)
                {
                    Debug.LogWarning("[PredatorPaint] The outline or shadow of '" + text + "' is narrower than designed: the font file of " + font.name + " was not found.");
                    return null;
                }
                made = MakeFont(source, size, pad, path, font);
                if (made == null) return null;
            }
            made.TryAddCharacters(text);
            return made;
        }

        private static TMP_FontAsset FindMatchingTmpFont(string family)
        {
            if (string.IsNullOrEmpty(family)) return null;
            foreach (string guid in AssetDatabase.FindAssets("t:TMP_FontAsset " + family.Split(',')[0].Trim(' ', '\\'', '"')))
            {
                string path = AssetDatabase.GUIDToAssetPath(guid);
                if (!path.Contains("_wide")) return AssetDatabase.LoadAssetAtPath<TMP_FontAsset>(path); // those are ours, for outlines
            }
            return null;
        }
    }

    /// The usual button settings, and the looks below them
    [CustomEditor(typeof(PredatorButton), true), CanEditMultipleObjects]
    public class PredatorButtonEditor : UnityEditor.UI.ButtonEditor
    {
        public override void OnInspectorGUI()
        {
            base.OnInspectorGUI();
            serializedObject.Update();
            foreach (var name in new[] { "on", "oneOfMany", "onChanged", "page", "looks", "art", "group", "seconds", "easing" })
            {
                var p = serializedObject.FindProperty(name); // the first four only exist on toggles
                if (p != null) EditorGUILayout.PropertyField(p, true);
            }
            serializedObject.ApplyModifiedProperties();
        }
    }
}
#endif
`;
}

function escapeAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function sanitizeFile(s: string): string {
  return s.replace(/[^a-zA-Z0-9_-]/g, '_');
}
