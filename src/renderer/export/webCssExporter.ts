import { PredatorProject, SceneNode } from '@shared/types/scene';
import { effectsAndStrokesToBoxShadow, fillsToCssBackground } from '../components/canvas/NodeRenderer';

export interface WebExportResult {
  html: string;
  css: string;
}

export function exportNodeToWebHtmlCss(rootNode: SceneNode, project: PredatorProject): WebExportResult {
  const cssRules: string[] = [];

  const buildNode = (node: SceneNode, inAutoLayout: boolean, indent = '  '): string => {
    if (!node.visible) return '';
    const cls = sanitizeClass(node.id);
    const rules: string[] = [];

    rules.push(`position: ${inAutoLayout ? 'relative' : 'absolute'};`);
    if (!inAutoLayout) {
      rules.push(`left: ${node.x}px;`, `top: ${node.y}px;`);
    }
    rules.push(
      `width: ${inAutoLayout && node.sizingHorizontal === 'fill' ? '100%' : `${node.width}px`};`,
      `height: ${inAutoLayout && node.sizingVertical === 'fill' ? '100%' : `${node.height}px`};`
    );

    if (node.opacity < 1) rules.push(`opacity: ${node.opacity};`);
    const radius = Array.isArray(node.cornerRadius)
      ? node.cornerRadius.map((r) => `${r}px`).join(' ')
      : node.type === 'ellipse'
        ? '50%'
        : `${node.cornerRadius}px`;
    if (radius !== '0px') rules.push(`border-radius: ${radius};`);

    if (node.type !== 'text') {
      const bg = fillsToCssBackground(node.fills);
      if (bg !== 'transparent') rules.push(`background: ${bg};`);
      const shadow = effectsAndStrokesToBoxShadow(node.strokes, node.effects);
      if (shadow !== 'none') rules.push(`box-shadow: ${shadow};`);
    }

    if (node.autoLayout?.enabled) {
      const al = node.autoLayout;
      rules.push(
        `display: flex;`,
        `flex-direction: ${al.direction === 'vertical' ? 'column' : 'row'};`,
        ...(al.direction === 'wrap' ? ['flex-wrap: wrap;'] : []),
        `gap: ${al.gap}px;`,
        `padding: ${al.padding.top}px ${al.padding.right}px ${al.padding.bottom}px ${al.padding.left}px;`,
        `justify-content: ${al.justifyContent === 'start' ? 'flex-start' : al.justifyContent === 'end' ? 'flex-end' : al.justifyContent};`,
        `align-items: ${al.alignItems === 'start' ? 'flex-start' : al.alignItems === 'end' ? 'flex-end' : al.alignItems};`
      );
    }

    if (node.type === 'text' && node.text) {
      const tx = node.text;
      const fill = node.fills.find((f) => f.enabled);
      rules.push(
        `display: flex;`,
        `align-items: center;`,
        `justify-content: ${tx.textAlign === 'center' ? 'center' : tx.textAlign === 'right' ? 'flex-end' : 'flex-start'};`,
        `font-family: ${tx.fontFamily};`,
        `font-size: ${tx.fontSize}px;`,
        `font-weight: ${tx.fontWeight};`,
        `letter-spacing: ${tx.letterSpacing}px;`,
        `color: ${fill?.color ?? '#ffffff'};`
      );
    }

    if (node.transition) {
      rules.push(`transition: all ${node.transition.durationMs}ms ease-out;`);
    }

    cssRules.push(`.${cls} {\n  ${rules.join('\n  ')}\n}`);

    if (node.states?.hover) {
      const h = node.states.hover;
      const hRules: string[] = ['cursor: pointer;'];
      if (h.scale) hRules.push(`transform: scale(${h.scale});`);
      if (h.fills) hRules.push(`background: ${fillsToCssBackground(h.fills)};`);
      if (h.effects) hRules.push(`box-shadow: ${effectsAndStrokesToBoxShadow(node.strokes, h.effects)};`);
      cssRules.push(`.${cls}:hover {\n  ${hRules.join('\n  ')}\n}`);
    }

    if (node.type === 'text' && node.text) {
      const txt = node.text.uppercase ? node.text.content.toUpperCase() : node.text.content;
      return `${indent}<div class="${cls}">${txt}</div>`;
    }

    const tag = node.componentTag === 'button' || node.states?.hover ? 'button' : 'div';
    const childrenHtml = node.childIds
      .map((cid) => project.nodes[cid])
      .filter(Boolean)
      .map((child) => buildNode(child, Boolean(node.autoLayout?.enabled), indent + '  '))
      .join('\n');

    return childrenHtml
      ? `${indent}<${tag} class="${cls}">\n${childrenHtml}\n${indent}</${tag}>`
      : `${indent}<${tag} class="${cls}"></${tag}>`;
  };

  const bodyHtml = buildNode({ ...rootNode, x: 0, y: 0 }, true, '    ');
  const css = `body { margin: 0; background: #070a12; display: grid; place-items: center; min-height: 100vh; }\nbutton { border: none; font: inherit; }\n\n${cssRules.join('\n\n')}`;
  const html = `<!DOCTYPE html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <title>${rootNode.name}</title>\n    <link rel="stylesheet" href="styles.css" />\n  </head>\n  <body>\n${bodyHtml}\n  </body>\n</html>\n`;

  return { html, css };
}

function sanitizeClass(id: string): string {
  return `pp-${id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}
