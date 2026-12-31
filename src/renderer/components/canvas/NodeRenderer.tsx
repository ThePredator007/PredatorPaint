import React, { useState } from 'react';
import {
  FillLayer,
  InteractionStateName,
  LayerEffect,
  PredatorProject,
  SceneNode,
  StrokeLayer,
} from '@shared/types/scene';
import { nodeToLocalSvgPath } from '../../engine/vectorGeometry';
import { brushStrokeToSvgPath, evaluateNodeKeyframeAtFrame } from '../../engine/brushAndStoryEngine';

interface NodeRendererProps {
  node: SceneNode;
  project: PredatorProject;
  isChildOfAutoLayout?: boolean;
  selectedIds: string[];
  activeEditState: InteractionStateName;
  showNineSliceGuides: boolean;
  interactiveMode?: boolean;
  animationFrame?: number;
  onSelectNode?: (nodeId: string, multi: boolean, e: React.MouseEvent) => void;
  onNavigateFrame?: (targetFrameId: string) => void;
}

export function fillsToCssBackground(fills: FillLayer[]): string {
  const active = fills.filter((f) => f.enabled);
  if (active.length === 0) return 'transparent';

  return [...active]
    .reverse()
    .map((f) => {
      if (f.type === 'solid') {
        return hexWithOpacity(f.color ?? '#ffffff', f.opacity ?? 1);
      }
      const stops = (
        f.stops ?? [
          { offset: 0, color: '#38bdf8' },
          { offset: 1, color: '#6366f1' },
        ]
      )
        .map((s) => `${hexWithOpacity(s.color, (s.opacity ?? 1) * (f.opacity ?? 1))} ${Math.round(s.offset * 100)}%`)
        .join(', ');

      if (f.type === 'radial-gradient') {
        return `radial-gradient(circle at center, ${stops})`;
      }
      return `linear-gradient(${f.angle ?? 180}deg, ${stops})`;
    })
    .join(', ');
}

export function effectsAndStrokesToBoxShadow(strokes: StrokeLayer[], effects: LayerEffect[]): string {
  const parts: string[] = [];

  for (const s of strokes.filter((st) => st.enabled && st.width > 0)) {
    const col = hexWithOpacity(s.color, s.opacity ?? 1);
    if (s.align === 'inside') {
      parts.push(`inset 0 0 0 ${s.width}px ${col}`);
    } else if (s.align === 'outside') {
      parts.push(`0 0 0 ${s.width}px ${col}`);
    } else {
      parts.push(`0 0 0 ${s.width / 2}px ${col}`, `inset 0 0 0 ${s.width / 2}px ${col}`);
    }
  }

  for (const ef of effects.filter((e) => e.enabled)) {
    const col = ef.color ?? '#000000';
    if (ef.type === 'drop-shadow') {
      parts.push(`${ef.x ?? 0}px ${ef.y ?? 8}px ${ef.blur}px ${ef.spread ?? 0}px ${col}`);
    } else if (ef.type === 'inner-shadow') {
      parts.push(`inset ${ef.x ?? 0}px ${ef.y ?? 4}px ${ef.blur}px ${ef.spread ?? 0}px ${col}`);
    } else if (ef.type === 'outer-glow') {
      parts.push(`0 0 ${ef.blur}px ${ef.spread ?? 0}px ${col}`);
    } else if (ef.type === 'inner-glow') {
      parts.push(`inset 0 0 ${ef.blur}px ${ef.spread ?? 0}px ${col}`);
    } else if (ef.type === 'bevel') {
      parts.push(
        `inset 0 2px ${Math.max(1, ef.blur)}px rgba(255,255,255,0.35)`,
        `inset 0 -2px ${Math.max(1, ef.blur)}px rgba(0,0,0,0.55)`
      );
    }
  }

  return parts.length > 0 ? parts.join(', ') : 'none';
}

export function hexWithOpacity(hex: string, opacity: number): string {
  if (opacity >= 0.999 || !hex.startsWith('#')) return hex;
  const clean = hex.slice(1);
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return hex;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${Number(opacity.toFixed(3))})`;
}

export const NodeRenderer: React.FC<NodeRendererProps> = ({
  node,
  project,
  isChildOfAutoLayout = false,
  selectedIds,
  activeEditState,
  showNineSliceGuides,
  interactiveMode = false,
  animationFrame,
  onSelectNode,
  onNavigateFrame,
}) => {
  const [liveState, setLiveState] = useState<InteractionStateName>('default');

  if (!node.visible) return null;

  const activePage = project.pages.find((p) => p.id === project.activePageId);
  const kfEval =
    animationFrame !== undefined && activePage?.timeline?.nodeKeyframes[node.id]
      ? evaluateNodeKeyframeAtFrame(activePage.timeline.nodeKeyframes[node.id], animationFrame)
      : null;

  const isSelected = selectedIds.includes(node.id);
  const effectiveStateName: InteractionStateName = interactiveMode
    ? liveState
    : isSelected
      ? activeEditState
      : 'default';

  const override = effectiveStateName !== 'default' ? node.states?.[effectiveStateName] : undefined;
  const fills = override?.fills ?? node.fills;
  const strokes = override?.strokes ?? node.strokes;
  const effects = override?.effects ?? node.effects;
  const opacity = kfEval?.opacity ?? override?.opacity ?? node.opacity;
  const scale = kfEval?.scale ?? override?.scale ?? 1;
  const offsetX = override?.offsetX ?? 0;
  const offsetY = override?.offsetY ?? 0;
  const animX = kfEval?.x ?? node.x;
  const animY = kfEval?.y ?? node.y;
  const animRot = kfEval?.rotation ?? node.rotation;

  const blurEffect = effects.find((e) => e.enabled && e.type === 'layer-blur');
  const radiusCss = Array.isArray(node.cornerRadius)
    ? node.cornerRadius.map((r) => `${r}px`).join(' ')
    : node.type === 'ellipse'
      ? '50%'
      : `${node.cornerRadius}px`;

  const auto = node.autoLayout?.enabled ? node.autoLayout : undefined;
  const isVectorShape =
    node.type === 'polygon' ||
    node.type === 'star' ||
    node.type === 'path' ||
    node.type === 'speech-bubble' ||
    node.type === 'drawing';

  const transitionCss = node.transition
    ? `all ${node.transition.durationMs}ms ${node.transition.easing === 'spring' ? 'cubic-bezier(0.34, 1.56, 0.64, 1)' : node.transition.easing}`
    : interactiveMode
      ? 'all 140ms ease-out'
      : undefined;

  const transformParts: string[] = [];
  if (animRot) transformParts.push(`rotate(${animRot}deg)`);
  if (scale !== 1) transformParts.push(`scale(${scale})`);
  if (offsetX || offsetY) transformParts.push(`translate(${offsetX}px, ${offsetY}px)`);

  const containerStyle: React.CSSProperties = {
    position: isChildOfAutoLayout ? 'relative' : 'absolute',
    left: isChildOfAutoLayout ? undefined : animX,
    top: isChildOfAutoLayout ? undefined : animY,
    width:
      isChildOfAutoLayout && node.sizingHorizontal === 'fill'
        ? '100%'
        : isChildOfAutoLayout && node.sizingHorizontal === 'hug'
          ? 'auto'
          : node.width,
    height:
      isChildOfAutoLayout && node.sizingVertical === 'fill'
        ? '100%'
        : isChildOfAutoLayout && node.sizingVertical === 'hug'
          ? 'auto'
          : node.height,
    flexShrink: isChildOfAutoLayout ? 0 : undefined,
    opacity,
    mixBlendMode: node.blendMode === 'plus-lighter' ? 'screen' : (node.blendMode as React.CSSProperties['mixBlendMode']),
    borderRadius: isVectorShape || node.type === 'text' ? undefined : radiusCss,
    background: isVectorShape || node.type === 'text' ? 'transparent' : fillsToCssBackground(fills),
    boxShadow: isVectorShape || node.type === 'text' ? undefined : effectsAndStrokesToBoxShadow(strokes, effects),
    filter: blurEffect ? `blur(${blurEffect.blur}px)` : undefined,
    overflow: node.clipContent && node.type === 'frame' ? 'hidden' : 'visible',
    transform: transformParts.length > 0 ? transformParts.join(' ') : undefined,
    transition: transitionCss,
    cursor: interactiveMode && (node.states?.hover || node.navigateToFrameId) ? 'pointer' : undefined,
    display: auto ? 'flex' : node.type === 'text' ? 'flex' : 'block',
    flexDirection: auto ? (auto.direction === 'vertical' ? 'column' : 'row') : undefined,
    flexWrap: auto?.direction === 'wrap' ? 'wrap' : undefined,
    gap: auto ? `${auto.gap}px` : undefined,
    padding: auto
      ? `${auto.padding.top}px ${auto.padding.right}px ${auto.padding.bottom}px ${auto.padding.left}px`
      : undefined,
    justifyContent: auto
      ? mapFlexJustify(auto.justifyContent)
      : node.type === 'text'
        ? mapTextHAlign(node.text?.textAlign)
        : undefined,
    alignItems: auto
      ? mapFlexAlign(auto.alignItems)
      : node.type === 'text'
        ? mapTextVAlign(node.text?.verticalAlign)
        : undefined,
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (interactiveMode) {
      if (node.states?.pressed) setLiveState('pressed');
      return;
    }
    if (node.locked) return;
    e.stopPropagation();
    onSelectNode?.(node.id, e.shiftKey, e);
  };

  const handleClick = (e: React.MouseEvent) => {
    if (!interactiveMode) return;
    if (node.navigateToFrameId) {
      e.stopPropagation();
      onNavigateFrame?.(node.navigateToFrameId);
    }
  };

  return (
    <div
      data-node-id={node.id}
      style={containerStyle}
      onMouseDown={handleMouseDown}
      onClick={handleClick}
      onMouseEnter={() => interactiveMode && (node.states?.hover || node.navigateToFrameId) && setLiveState('hover')}
      onMouseLeave={() => interactiveMode && setLiveState('default')}
      onMouseUp={() => interactiveMode && setLiveState(node.states?.hover ? 'hover' : 'default')}
    >
      {!interactiveMode && node.type === 'frame' && node.parentId === null && (
        <div
          style={{
            position: 'absolute',
            top: -22,
            left: 0,
            fontSize: 11,
            fontWeight: 700,
            color: isSelected ? '#38bdf8' : '#94a3b8',
            whiteSpace: 'nowrap',
            pointerEvents: 'none',
          }}
        >
          {node.name}
        </div>
      )}

      {node.type === 'drawing' ? (
        <svg
          width={node.width}
          height={node.height}
          viewBox={`0 0 ${Math.max(1, node.width)} ${Math.max(1, node.height)}`}
          style={{ overflow: 'visible', display: 'block' }}
        >
          {(node.brushStrokes ?? []).map((st) => (
            <path
              key={st.id}
              d={brushStrokeToSvgPath(st)}
              fill={st.color}
              fillOpacity={st.opacity}
            />
          ))}
        </svg>
      ) : (
        isVectorShape && <VectorSvgContent node={node} fills={fills} strokes={strokes} effects={effects} />
      )}

      {/* Speech Bubble Overlay Text & Speaker Tag */}
      {node.type === 'speech-bubble' && node.text && (
        <div
          style={{
            position: 'absolute',
            inset: '10px 16px 26px 16px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          {node.speechBubble?.speaker && (
            <span
              style={{
                position: 'absolute',
                top: -20,
                left: 8,
                background: '#38bdf8',
                color: '#06131f',
                fontSize: 10,
                fontWeight: 900,
                padding: '2px 8px',
                borderRadius: 6,
                letterSpacing: 1,
              }}
            >
              {node.speechBubble.speaker}
            </span>
          )}
          <span
            style={{
              color: '#f8fafc',
              fontFamily: node.text.fontFamily,
              fontSize: node.text.fontSize,
              fontWeight: node.text.fontWeight,
              textAlign: 'center',
              lineHeight: 1.28,
            }}
          >
            {node.text.content}
          </span>
        </div>
      )}

      {node.type === 'image' && node.imageUrl && (
        <img
          src={node.imageUrl}
          alt={node.name}
          draggable={false}
          style={{ width: '100%', height: '100%', objectFit: 'contain', borderRadius: radiusCss }}
        />
      )}

      {node.type === 'text' && node.text && (
        <TextContent node={node} fills={fills} effects={effects} overrideColor={override?.textColor} />
      )}

      {node.childIds.map((cid) => {
        const child = project.nodes[cid];
        if (!child) return null;
        return (
          <NodeRenderer
            key={cid}
            node={child}
            project={project}
            isChildOfAutoLayout={Boolean(auto)}
            selectedIds={selectedIds}
            activeEditState={activeEditState}
            showNineSliceGuides={showNineSliceGuides}
            interactiveMode={interactiveMode}
            animationFrame={animationFrame}
            onSelectNode={onSelectNode}
            onNavigateFrame={onNavigateFrame}
          />
        );
      })}

      {!interactiveMode && showNineSliceGuides && isSelected && node.nineSlice?.enabled && (
        <NineSliceOverlay slice={node.nineSlice} />
      )}

      {!interactiveMode && isSelected && (
        <div
          style={{
            position: 'absolute',
            inset: -1,
            border: '1.5px solid #38bdf8',
            pointerEvents: 'none',
            zIndex: 40,
          }}
        />
      )}
    </div>
  );
};

const VectorSvgContent: React.FC<{
  node: SceneNode;
  fills: FillLayer[];
  strokes: StrokeLayer[];
  effects: LayerEffect[];
}> = ({ node, fills, strokes, effects }) => {
  const gradId = `grad-${node.id}`;
  const activeFill = fills.find((f) => f.enabled);
  const activeStroke = strokes.find((s) => s.enabled);
  const glowOrShadow = effects.find((e) => e.enabled && (e.type === 'outer-glow' || e.type === 'drop-shadow'));
  const pathData = nodeToLocalSvgPath(node);

  const dropFilter = glowOrShadow
    ? `drop-shadow(${glowOrShadow.x ?? 0}px ${glowOrShadow.y ?? 0}px ${Math.max(1, glowOrShadow.blur / 2)}px ${glowOrShadow.color ?? '#38bdf8'})`
    : undefined;

  return (
    <svg
      width={node.width}
      height={node.height}
      viewBox={`0 0 ${Math.max(1, node.width)} ${Math.max(1, node.height)}`}
      style={{ overflow: 'visible', display: 'block', filter: dropFilter }}
    >
      <defs>
        {activeFill && activeFill.type === 'linear-gradient' && (
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            {(activeFill.stops ?? []).map((s, idx) => (
              <stop
                key={idx}
                offset={`${Math.round(s.offset * 100)}%`}
                stopColor={s.color}
                stopOpacity={(s.opacity ?? 1) * (activeFill.opacity ?? 1)}
              />
            ))}
          </linearGradient>
        )}
        {activeFill && activeFill.type === 'radial-gradient' && (
          <radialGradient id={gradId} cx="50%" cy="50%" r="50%">
            {(activeFill.stops ?? []).map((s, idx) => (
              <stop
                key={idx}
                offset={`${Math.round(s.offset * 100)}%`}
                stopColor={s.color}
                stopOpacity={(s.opacity ?? 1) * (activeFill.opacity ?? 1)}
              />
            ))}
          </radialGradient>
        )}
      </defs>
      <path
        d={pathData}
        fill={
          !activeFill
            ? 'none'
            : activeFill.type === 'solid'
              ? hexWithOpacity(activeFill.color ?? '#38bdf8', activeFill.opacity ?? 1)
              : `url(#${gradId})`
        }
        stroke={activeStroke ? hexWithOpacity(activeStroke.color, activeStroke.opacity ?? 1) : 'none'}
        strokeWidth={activeStroke ? activeStroke.width : 0}
        strokeDasharray={activeStroke?.dashArray?.join(' ')}
      />
    </svg>
  );
};

const TextContent: React.FC<{
  node: SceneNode;
  fills: FillLayer[];
  effects: LayerEffect[];
  overrideColor?: string;
}> = ({ node, fills, effects, overrideColor }) => {
  const txt = node.text!;
  const activeFill = fills.find((f) => f.enabled);
  const textShadows = effects
    .filter((e) => e.enabled && (e.type === 'drop-shadow' || e.type === 'outer-glow'))
    .map((e) => `${e.x ?? 0}px ${e.y ?? 0}px ${e.blur}px ${e.color ?? '#000000'}`)
    .join(', ');

  const isGradientText = activeFill && activeFill.type !== 'solid' && !overrideColor;

  return (
    <span
      style={{
        width: '100%',
        fontFamily: txt.fontFamily,
        fontSize: txt.fontSize,
        fontWeight: txt.fontWeight,
        letterSpacing: `${txt.letterSpacing}px`,
        lineHeight: txt.lineHeight,
        textAlign: txt.textAlign,
        textTransform: txt.uppercase ? 'uppercase' : 'none',
        color: overrideColor ?? (activeFill?.type === 'solid' ? activeFill.color : '#ffffff'),
        background: isGradientText ? fillsToCssBackground([activeFill]) : undefined,
        WebkitBackgroundClip: isGradientText ? 'text' : undefined,
        WebkitTextFillColor: isGradientText ? 'transparent' : undefined,
        textShadow: textShadows || undefined,
        whiteSpace: 'pre-wrap',
        pointerEvents: 'none',
      }}
    >
      {txt.content}
    </span>
  );
};

const NineSliceOverlay: React.FC<{ slice: NonNullable<SceneNode['nineSlice']> }> = ({ slice }) => (
  <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 35 }}>
    <div style={{ position: 'absolute', left: 0, right: 0, top: slice.top, borderTop: '1px dashed #f97316' }} />
    <div style={{ position: 'absolute', left: 0, right: 0, bottom: slice.bottom, borderBottom: '1px dashed #f97316' }} />
    <div style={{ position: 'absolute', top: 0, bottom: 0, left: slice.left, borderLeft: '1px dashed #f97316' }} />
    <div style={{ position: 'absolute', top: 0, bottom: 0, right: slice.right, borderRight: '1px dashed #f97316' }} />
  </div>
);

function mapFlexJustify(j: string): React.CSSProperties['justifyContent'] {
  if (j === 'center') return 'center';
  if (j === 'end') return 'flex-end';
  if (j === 'space-between') return 'space-between';
  return 'flex-start';
}

function mapFlexAlign(a: string): React.CSSProperties['alignItems'] {
  if (a === 'center') return 'center';
  if (a === 'end') return 'flex-end';
  if (a === 'stretch') return 'stretch';
  return 'flex-start';
}

function mapTextHAlign(a?: string): React.CSSProperties['justifyContent'] {
  if (a === 'center') return 'center';
  if (a === 'right') return 'flex-end';
  return 'flex-start';
}

function mapTextVAlign(a?: string): React.CSSProperties['alignItems'] {
  if (a === 'middle') return 'center';
  if (a === 'bottom') return 'flex-end';
  return 'flex-start';
}
