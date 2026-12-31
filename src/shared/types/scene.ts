export type WorkspaceMode = 'design' | 'animation' | 'vfx' | 'pixel';

export type NodeType =
  | 'frame'
  | 'group'
  | 'rectangle'
  | 'ellipse'
  | 'polygon'
  | 'star'
  | 'path'
  | 'drawing'
  | 'speech-bubble'
  | 'text'
  | 'image'
  | 'cel'
  | 'emitter'
  | 'pixel-sprite'
  | 'bone'
  | 'slot';

export type ToolType =
  | 'select'
  | 'hand'
  | 'frame'
  | 'rectangle'
  | 'ellipse'
  | 'polygon'
  | 'star'
  | 'pen'
  | 'brush'
  | 'eraser'
  | 'speech-bubble'
  | 'text'
  | 'emitter'
  | 'pixel-pencil'
  | 'pixel-eraser'
  | 'pixel-fill'
  | 'pixel-eyedropper'
  | 'pixel-dither';

export type PixelDirection = 'S' | 'SE' | 'E' | 'NE' | 'N' | 'NW' | 'W' | 'SW';
export type PixelPerspective = 'top-down' | '3/4-top-down' | 'side-view' | 'isometric';

export interface PixelSkeletonJoints {
  head: [number, number];
  neck: [number, number];
  hips: [number, number];
  leftHand: [number, number];
  rightHand: [number, number];
  leftFoot: [number, number];
  rightFoot: [number, number];
  weaponTip?: [number, number];
  /** Where held items attach (the drawn hands), and the angle of the main hand in degrees, y down */
  grip?: [number, number];
  offGrip?: [number, number];
  weaponAngleDeg?: number;
  /** Known only for characters rendered from 3D; template characters use fixed rules per direction */
  offAngleDeg?: number;
  gripBehind?: boolean;
  offGripBehind?: boolean;
}

export type EquipmentSlot = 'main-hand' | 'off-hand' | 'back';

/** Attachment point in character grid pixels */
export interface EquipmentAnchor {
  x: number;
  y: number;
  angleDeg: number;
}

/** How a sprite was rendered from 3D, so that matching items can be rendered later */
export interface Render3dSource {
  job: Record<string, any>;
  style: 'pixel' | 'painted';
  gridWidth: number;
  gridHeight: number;
  canvasPad: { x: number; top: number; bottom: number };
  /** Pixel style: how colors were chosen */
  maxColors?: number;
  lockPalette?: string | string[];
  /** Per clip: impact frame, the ground speed that matches the feet, in sprite pixels per second, and the muzzles of a machine's guns at the hit, [ahead, to the right, up] in sprite pixels */
  timing?: Record<string, { hitFrame?: number; hitFrames?: number[]; moveSpeed?: number; muzzles?: Array<[number, number, number]> }>;
}

/** Marks an item layer rendered from 3D; it is a child of its character node and follows its clip */
export interface Equipment3d {
  slot: EquipmentSlot;
  label: string;
  /** The item as it was ordered, to draw it again when the character changes */
  spec?: Record<string, any>;
  /** Per clip: where its tip or muzzle is at the hit, [ahead, to the right, up] in sprite pixels */
  tips?: Record<string, [number, number, number]>;
}

/** Everything needed to rebuild an equipment layer when its character gains clips or directions */
export interface PixelEquipmentSpec {
  slot: EquipmentSlot;
  label: string;
  item: PixelSpriteData;
  grip: [number, number];
  /** Direction the item art points in, grip to tip */
  itemAngleDeg: number;
  rotate: boolean;
  scale: number;
  outline: 'none' | 'black' | 'selective';
  anchors?: Partial<Record<PixelDirection, EquipmentAnchor>>;
}

export interface PixelAnimationFrame {
  /** RLE-compressed base64 palette index grid (0 = transparent, 1..N = palette[i-1]) */
  rleBase64: string;
  durationMs?: number;
  skeleton?: PixelSkeletonJoints;
}

export interface PixelAnimationClip {
  name: string;
  fps: number;
  loop: boolean;
  framesByDirection: Partial<Record<PixelDirection, PixelAnimationFrame[]>>;
}

export interface PixelSpriteData {
  gridWidth: number;
  gridHeight: number;
  perspective: PixelPerspective;
  directions: PixelDirection[];
  palette: string[];
  activeAnimation: string;
  activeDirection: PixelDirection;
  outlineStyle?: 'none' | 'black' | 'selective';
  shadingStyle?: 'flat' | 'cel' | 'hue-shifted' | 'dithered';
  animations: Record<string, PixelAnimationClip>;
  characterRecipe?: Record<string, any>;
  /** Extra canvas around the requested grid so weapons and effects fit. Pivot and world scale stay those of the inner grid. */
  canvasPad?: { x: number; top: number; bottom: number };
  /** Set on equipment layers, which are children of their character node */
  /** Palettes this sprite was moved to, oldest first; needed to redraw it in the same colors */
  styleLocks?: string[][];
  equipment?: PixelEquipmentSpec;
  equipment3d?: Equipment3d;
  render3d?: Render3dSource;
}

export type InteractionStateName = 'default' | 'hover' | 'pressed' | 'disabled' | 'focused' | 'on';

/** A part of the UI kit: drawn by its style at the size of the node, so it can be resized and get another style. */
export interface UiSkin {
  /** stone, wood, gothic, hologram, cartoon, modern */
  style: string;
  /** panel, title, button, tab, slot, bar, fill, round, box, switch, knob, tip, divider, link, backdrop, icon; text only carries a role */
  part: string;
  look?: 'normal' | 'hover' | 'pressed' | 'selected' | 'disabled';
  second?: boolean;
  /** Main color instead of the one of the style */
  accent?: string;
  /** Color of a filling, of a rare slot or of an icon */
  color?: string;
  icon?: string;
  /** Checkbox, switch or tab that is on: shows the state "on", its check mark, its knob at the other end */
  on?: boolean;
  /** Text: title, button, body, small */
  role?: string;
}

export type UiFxKind = 'shine' | 'glow' | 'damage' | 'melt' | 'cooldown' | 'reveal' | 'transition';
/** An effect of a game screen. Plays in the timeline; in Unity it becomes a component. */
export interface UiFx {
  kind: UiFxKind;
  /** Style of the UI kit it fits to. Default: that of the part */
  style?: string;
  color?: string;
  /** Seconds before it begins */
  delay?: number;
  /** Seconds from one time to the next */
  every?: number;
  /** How long it takes; cooldown: until the skill is ready */
  seconds?: number;
  strength?: number;
  /** reveal: pop, stamp, rise, unfold, fly, chest, count. transition: fade, wipe, iris, slices, burn, tiles */
  way?: string;
  /** fly: where it comes from, measured from its own place */
  fromX?: number;
  fromY?: number;
}

export type EasingName =
  | 'linear'
  | 'in'
  | 'out'
  | 'in-out'
  | 'ease-out'
  | 'ease-in-out'
  | 'spring'
  | 'back'
  | 'elastic'
  | 'hold'
  | `cubic-bezier(${string})`;

export interface GradientStop {
  offset: number;
  color: string;
  opacity?: number;
  tokenRef?: string;
}

export interface FillLayer {
  id: string;
  type: 'solid' | 'linear-gradient' | 'radial-gradient';
  enabled: boolean;
  color?: string;
  tokenRef?: string;
  opacity: number;
  angle?: number;
  x1?: number; // optional normalized 0..1 linear-gradient start X
  y1?: number; // optional normalized 0..1 linear-gradient start Y
  x2?: number; // optional normalized 0..1 linear-gradient end X
  y2?: number; // optional normalized 0..1 linear-gradient end Y
  centerX?: number; // 0..1 default 0.5
  centerY?: number; // 0..1 default 0.5
  radius?: number;  // 0..1 default 0.5
  stops?: GradientStop[];
}

export interface StrokeLayer {
  id: string;
  enabled: boolean;
  color: string;
  tokenRef?: string;
  width: number;
  opacity: number;
  align: 'inside' | 'center' | 'outside';
  lineCap?: 'butt' | 'round' | 'square';
  lineJoin?: 'miter' | 'round' | 'bevel';
  dashArray?: number[];
}

export interface LayerEffect {
  id: string;
  type: 'drop-shadow' | 'inner-shadow' | 'outer-glow' | 'inner-glow' | 'layer-blur' | 'bevel';
  enabled: boolean;
  color?: string;
  x?: number;
  y?: number;
  blur: number;
  spread?: number;
}

export interface AutoLayoutConfig {
  enabled: boolean;
  direction: 'horizontal' | 'vertical' | 'wrap';
  gap: number;
  padding: {
    top: number;
    right: number;
    bottom: number;
    left: number;
  };
  justifyContent: 'start' | 'center' | 'end' | 'space-between';
  alignItems: 'start' | 'center' | 'end' | 'stretch';
}

export interface NineSliceConfig {
  enabled: boolean;
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface BezierPoint {
  x: number;
  y: number;
  handleIn?: { x: number; y: number };
  handleOut?: { x: number; y: number };
}

export interface BrushPoint {
  x: number;
  y: number;
  pressure?: number;
}

export type BrushTextureKind = 'solid' | 'dry' | 'pencil' | 'gouache' | 'paper' | 'polygon-fill';

export interface BrushStroke {
  id: string;
  points: BrushPoint[];
  color: string;
  width: number;
  opacity: number;
  taperStart?: number;
  taperEnd?: number;
  smoothing?: number;
  cap?: 'round' | 'butt';
  texture?: BrushTextureKind;
  pressureCurve?: number; // exponent, default 1
  closedFill?: boolean;
  isEraser?: boolean;
}

export interface SpeechBubbleConfig {
  style: 'speech' | 'shout' | 'thought' | 'narration';
  speaker?: string;
  tailPosition: 'bottom-left' | 'bottom-right' | 'top-left' | 'none';
  tailOffset: number;
}

export interface TextStyleConfig {
  content: string;
  fontFamily: string;
  fontTokenRef?: string;
  fontSize: number;
  fontWeight: number;
  letterSpacing: number;
  lineHeight: number;
  textAlign: 'left' | 'center' | 'right';
  verticalAlign: 'top' | 'middle' | 'bottom';
  uppercase?: boolean;
  wordWrap?: boolean;
  strokeColor?: string;
  strokeWidth?: number;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
}

export interface StateOverride {
  fills?: FillLayer[];
  strokes?: StrokeLayer[];
  effects?: LayerEffect[];
  skin?: Partial<UiSkin>;
  opacity?: number;
  scale?: number;
  offsetX?: number;
  offsetY?: number;
  textColor?: string;
}

export interface TransitionConfig {
  durationMs: number;
  easing: EasingName;
}

export interface ProceduralMotionConfig {
  type: 'sway' | 'bob' | 'flicker' | 'boil' | 'parallax';
  enabled: boolean;
  amplitude?: number;
  speed?: number;
  depth?: number; // for parallax (0 = static, 1 = foreground, <0 = far background)
  seed?: number;
}

export interface EmitterBurst {
  frame: number;
  count: number;
  x?: number; // local px (defaults to boxW * 0.5)
  y?: number; // local px (defaults to boxH * 0.5)
  speed?: number;
  spreadAngle?: number;
}

export type EmitterPresetName =
  | 'smoke'
  | 'dust'
  | 'rain'
  | 'snow'
  | 'leaves'
  | 'fireflies'
  | 'embers'
  | 'sparks'
  | 'magic'
  | 'ash'
  | 'bubbles'
  | 'custom';

export interface EmitterConfig {
  preset: EmitterPresetName;
  seed: number;
  rate: number; // particles per second (set 0 for burst-only emitters!)
  lifetimeFrames: number;
  speed: number;
  spreadAngle: number;
  directionAngle: number;
  gravityY: number;
  windX: number;
  startSize: number;
  endSize: number;
  startOpacity: number;
  endOpacity: number;
  color: string;
  endColor?: string;
  blendMode?: 'normal' | 'lighter';
  stampPath?: string;
  bursts?: EmitterBurst[];
}

/** Where a UI element hangs on its parent when the screen has another shape. Missing = guessed from its place. */
export interface UiAnchor {
  horizontal?: 'left' | 'center' | 'right' | 'stretch';
  vertical?: 'top' | 'middle' | 'bottom' | 'stretch';
}

export interface SceneNode {
  id: string;
  name: string;
  type: NodeType;
  parentId: string | null;
  childIds: string[];
  visible: boolean;
  locked: boolean;
  clipContent?: boolean;
  maskNodeId?: string; // arbitrary shape mask node ID!
  isMask?: boolean;    // masks subsequent siblings in parent
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  pivotX?: number; // 0..1 default 0.5
  pivotY?: number; // 0..1 default 0.5
  scaleX?: number; // default 1
  scaleY?: number; // default 1
  skewX?: number;  // degrees, default 0
  skewY?: number;  // degrees, default 0
  sizingHorizontal: 'fixed' | 'hug' | 'fill';
  sizingVertical: 'fixed' | 'hug' | 'fill';
  opacity: number;
  blendMode: 'normal' | 'multiply' | 'screen' | 'overlay' | 'plus-lighter';
  cornerRadius: number | [number, number, number, number];
  fills: FillLayer[];
  strokes: StrokeLayer[];
  effects: LayerEffect[];
  autoLayout?: AutoLayoutConfig;
  nineSlice?: NineSliceConfig;
  anchor?: UiAnchor;
  skin?: UiSkin;
  uiFx?: UiFx[];
  // Shape & Vector properties
  polygonSides?: number;
  starInnerRadius?: number;
  svgPath?: string;
  intrinsicPathWidth?: number;
  intrinsicPathHeight?: number;
  points?: BezierPoint[];
  closedPath?: boolean;
  brushStrokes?: BrushStroke[];
  speechBubble?: SpeechBubbleConfig;
  imageUrl?: string;
  assetId?: string; // deduplicated project image asset reference
  // Cel & Emitter & Motion & Pixel Sprite properties
  celFrames?: Record<number, BrushStroke[]>;
  holdPreviousCel?: boolean;
  emitter?: EmitterConfig;
  motions?: ProceduralMotionConfig[];
  pixelSprite?: PixelSpriteData;
  // Bone, Slot & 2D Skinned Mesh properties (v4.5)
  boneLength?: number;
  boneColor?: string;
  slotAttachments?: Record<string, string>;
  activeAttachment?: string;
  mesh?: SkinnedMeshData;
  // Game-Feel Multi-Clip Sprite Animation & Motion Ghost Trail (v4.6)
  dungeonKit?: DungeonKitData;
  dungeonRoom?: DungeonRoomData;
  spriteClips?: SpriteClipSet;
  // Text properties
  text?: TextStyleConfig;
  // Interactive States & Prototyping
  states?: Partial<Record<Exclude<InteractionStateName, 'default'>, StateOverride>>;
  transition?: TransitionConfig;
  navigateToFrameId?: string;
  componentTag?: string;
  generatorMeta?: {
    kind: 'paint_over' | 'ink_outline';
    params: Record<string, any>;
  };
}

// ============================================================================
// 2D LINE ANIMATION, IK, AUDIO, CAMERA & STORYTELLING TIMELINE
// ============================================================================

export interface OnionSkinConfig {
  enabled: boolean;
  prevFrames: number;
  nextFrames: number;
  opacity: number;
}

export interface CelLayer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  opacity: number;
  holdPreviousCel: boolean;
  frames: Record<number, BrushStroke[]>;
}

export interface CameraKeyframe {
  frame: number;
  x: number;
  y: number;
  zoom: number;
  rotation: number;
  shake?: number;
  easing: EasingName;
}

export interface NodeKeyframe {
  frame: number;
  x?: number;
  y?: number;
  scale?: number;
  scaleX?: number;
  scaleY?: number;
  skewX?: number;
  skewY?: number;
  rotation?: number;
  opacity?: number;
  fillColor?: string;
  svgPath?: string;
  activeAttachment?: string;
  activeClip?: string;
  easing?: EasingName;
}

export interface SpriteClipEvent {
  type: 'footstep' | 'hit' | 'vfx' | 'sfx' | 'custom';
  name?: string;
  payload?: Record<string, any>;
}

export interface SpriteClipFrame {
  assetId: string;
  /** How many timeline frames this pose holds (e.g. anticipation=3, strike=1, impact hold=3) */
  durationFrames: number;
  offsetX?: number;
  offsetY?: number;
  scaleX?: number;
  scaleY?: number;
  events?: SpriteClipEvent[];
}

export interface GhostTrailConfig {
  enabled: boolean;
  count: number;       // 1..5 afterimages
  stepFrames: number;  // frames behind current frame (default 1)
  tintColor: string;   // e.g. '#f97316' or '#38bdf8'
  opacity: number;     // 0.1..0.8 (starting alpha for newest ghost)
}

export interface SpriteAnimationClip {
  name: string;
  fps: number;
  loop: boolean;
  frames: SpriteClipFrame[];
  ghostTrail?: GhostTrailConfig;
}

/** One editable layer of a painted effect. Lengths are in character heights, times are 0..1 of the clip. */
/** Drawing styles shared by 3D-rendered characters and painted effects */
export type DrawingLook = 'soft' | 'cel' | 'original' | 'lowpoly' | 'anime' | 'comic' | 'clay' | 'flat' | 'rendered';

export interface PaintedVfxLayer {
  name: string;
  type: 'fire' | 'smoke' | 'sparks' | 'ring' | 'slash' | 'flash' | 'bolt' | 'shards' | 'sigil' | 'glow' | 'comet' | 'beam' | 'vortex' | 'dome' | 'pool' | 'crack' | 'orbit' | 'trails' | 'rays' | 'ribbon' | 'thrust' | 'fall' | 'mist' | 'portal';
  /** Brightest first */
  colors: string[];
  size: number;
  start?: number;
  end?: number;
  forward?: number;
  side?: number;
  up?: number;
  count?: number;
  spread?: number;
  rise?: number;
  drift?: number;
  thickness?: number;
  angle?: number;
  arc?: number;
  tilt?: number;
  spin?: number;
  plane?: 'ground' | 'screen';
  shape?: 'streak' | 'dot' | 'plus' | 'star' | 'drop' | 'arrow' | 'zed';
  roughness?: number;
  opacity?: number;
  blend?: 'normal' | 'add';
  halo?: number;
  outline?: boolean;
  hidden?: boolean;
  seed?: number;
  /** Lies on the ground or behind the body: attached to a character it is drawn behind it */
  behind?: boolean;
  /** ring, trails: moves towards the middle, for charging up */
  inward?: boolean;
}

/** What the game does at the strongest moment of an effect. at: 0..1 of the clip, stop: seconds */
export interface VfxFeel {
  at: number;
  shake?: number;
  stop?: number;
  light?: number;
}

/** Effects that belong to one skill */
export interface VfxSkillStage {
  name: string;
  kind: 'projectile' | 'beam' | 'sky' | 'nova';
  stage: 'cast' | 'travel' | 'impact' | 'residue';
  /** Seconds after which the next stage begins; 0 = when it arrives */
  next: number;
  /** travel: character heights per second */
  speed?: number;
}

/** A set of dungeon tiles and props, rendered with the camera of the painted characters. */
export interface DungeonKitData {
  name: string;
  gridSize: number;
  elevation: number;
  tileWidth: number;
  tileHeight: number;
  /** Pixels a tall or low wall rises above its tile */
  wallRise: number;
  lowRise: number;
  floorVariants: number;
  /** Neighbor mask of each autotile: N 1, NE 2, E 4, SE 8, S 16, SW 32, W 64, NW 128 */
  blobMasks: number[];
  sheets: Array<{
    name: 'floor' | 'wall' | 'low' | 'pit' | 'shadow' | 'props';
    assetId: string;
    normalAssetId?: string;
    columns?: number;
    count?: number;
    cellWidth?: number;
    cellHeight?: number;
  }>;
  props: DungeonPropData[];
  flame?: { width: number; height: number; pivotX: number; pivotY: number; fps: number; frames: string[] };
  /** Settings it was rendered with */
  job?: Record<string, unknown>;
}

export interface DungeonPropData {
  name: string;
  /** Place in the props sheet */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Pixel rows below the ground point */
  foot: number;
  mount: 'floor' | 'wall' | 'cell';
  door?: boolean;
  flat?: boolean;
  backToWall?: boolean;
  /** Solid width and depth in character heights */
  footprint: [number, number] | null;
  boxes?: Array<[number, number, number, number]>;
  trigger?: [number, number];
  flame?: [number, number, number];
  flameScale?: number;
}

/** A room drawn from a text map; kept so that it can be changed and exported. */
export interface DungeonRoomData {
  kitId: string;
  map: string[];
  legend?: Record<string, string>;
  seed: number;
  /** Lower the walls that would hide floor behind them */
  cutaway: boolean;
  flames: boolean;
  scale: number;
  /** Generated children */
  parts: string[];
  /** Existing nodes standing in the room, in map cells */
  placed: Array<{ nodeId: string; x: number; y: number }>;
}

export interface PaintedVfxRecipe {
  /** Drawing style; the default is the painted look */
  look?: DrawingLook;
  layers: PaintedVfxLayer[];
  frames: number;
  fps: number;
  loop: boolean;
  gridSize: number;
  elevation: number;
  directions: 1 | 4 | 8;
  seed?: number;
  /** Frame width in pixels of the last drawing */
  width?: number;
  /** Character clip this effect belongs to, when attached to a character */
  clip?: string;
  /** Seconds after the start of that clip */
  delay?: number;
  /** Attached effect whose layers start at the tip or muzzle of what the character holds */
  at?: 'main-hand' | 'off-hand';
  /** Attached effect that is drawn behind the character */
  behind?: boolean;
  feel?: VfxFeel;
  skill?: VfxSkillStage;
}

export interface SpriteClipSet {
  activeClip: string;
  clips: Record<string, SpriteAnimationClip>;
  ghostTrail?: GhostTrailConfig;
  /** Set on sprites rendered from 3D, so game exports share one scale and stand on the pivot */
  pixelsPerUnit?: number;
  paintedVfx?: PaintedVfxRecipe;
  /** Plays the clip of the parent character and is invisible during clips it does not have */
  followsParent?: boolean;
  /** Drawn before the parent instead of on top of it */
  behindParent?: boolean;
  equipment3d?: Equipment3d;
  render3d?: Render3dSource;
}

export interface MeshVertex {
  u: number; // 0..1 normalized texture X
  v: number; // 0..1 normalized texture Y
  weights: Array<{ boneId: string; weight: number }>;
}

export interface SkinnedMeshData {
  enabled: boolean;
  cols?: number;
  rows?: number;
  vertices: MeshVertex[];
  triangles: number[]; // flat triplets [i0, i1, i2, ...]
  bindPoseMatrices: Record<string, [number, number, number, number, number, number]>;
}

export interface SpringBoneChain {
  id: string;
  boneIds: string[];
  stiffness: number; // 0.05..1.0
  damping: number;   // 0.05..0.95
  gravity: number;   // px/frame^2
  windX: number;
  windAmp: number;
  windFreq: number;
  seed: number;
  enabled: boolean;
}

export interface RigConstraint {
  id: string;
  type: 'transform' | 'aim';
  sourceNodeId: string;
  targetNodeId: string;
  rotateMix?: number;
  translateMix?: number;
  scaleMix?: number;
  offsetRotation?: number;
  minAngle?: number;
  maxAngle?: number;
  enabled: boolean;
}

export interface DrawOrderKeyframe {
  frame: number;
  parentId: string;
  childOrder: string[];
}

export interface TwoBoneIkConstraint {
  id: string;
  rootNodeId: string;
  midNodeId: string;
  endNodeId: string;
  targetNodeId: string;
  bendDirection?: 1 | -1;
  endRotation?: 'follow' | 'target' | 'fixed';
  minRootAngle?: number;
  maxRootAngle?: number;
  minMidAngle?: number;
  maxMidAngle?: number;
  mix?: number; // 0..1 FK/IK blend (default 1)
  enabled: boolean;
}

export interface AudioTrackClip {
  id: string;
  name: string;
  filePath?: string;
  assetId?: string;
  startFrame: number;
  durationFrames?: number;
  volume: number; // 0..1
  fadeInFrames?: number;
  fadeOutFrames?: number;
  waveformPeaks?: number[];
}

export interface SubtitleStyle {
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  textColor?: string;
  speakerColor?: string;
  strokeColor?: string;
  strokeWidth?: number;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  backgroundMode?: 'none' | 'bar' | 'box';
  backgroundColor?: string;
  borderColor?: string;
  cornerRadius?: number;
  position?: 'bottom' | 'top';
  margin?: number;
  paddingX?: number;
  paddingY?: number;
  maxWidth?: number;
  wordWrap?: boolean;
  typewriter?: boolean;
  charsPerSecond?: number;
  fadeInFrames?: number;
  fadeOutFrames?: number;
}

export interface StoryShot {
  id: string;
  name: string;
  startFrame: number;
  endFrame: number;
  speaker?: string;
  subtitle?: string;
  transition?: 'cut' | 'fade' | 'flash' | 'black';
  style?: SubtitleStyle;
}

export interface StoryTimeline {
  fps: number;
  totalFrames: number;
  currentFrame: number;
  loop: boolean;
  stageWidth: number;
  stageHeight: number;
  activeCelLayerId: string;
  onionSkin: OnionSkinConfig;
  celLayers: CelLayer[];
  cameraKeyframes: CameraKeyframe[];
  nodeKeyframes: Record<string, NodeKeyframe[]>;
  ikConstraints?: TwoBoneIkConstraint[];
  springChains?: SpringBoneChain[];
  rigConstraints?: RigConstraint[];
  drawOrderKeyframes?: DrawOrderKeyframe[];
  audioTracks?: AudioTrackClip[];
  shots: StoryShot[];
}

export interface ReferenceOverlay {
  enabled: boolean;
  imageDataUrl?: string;
  name?: string;
  opacity: number;
  mode: 'underlay' | 'side-by-side';
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DesignToken {
  id: string;
  name: string;
  category: 'color' | 'spacing' | 'radius' | 'font';
  value: string | number;
  description?: string;
}

export interface ProjectFontAsset {
  id: string;
  family: string;
  filePath?: string;
  dataUrl?: string; // embedded base64 font data if embedded
}

export interface ProjectImageAsset {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string;
  sha256?: string;
}

export interface SequenceEntry {
  id: string;
  pageId: string;
  startFrame?: number;
  endFrame?: number;
  transition: 'cut' | 'dissolve' | 'fade-black';
  transitionFrames: number;
}

export interface DocumentPage {
  id: string;
  name: string;
  rootIds: string[];
  background: string;
  timeline?: StoryTimeline;
  reference?: ReferenceOverlay;
}

/** One look for the whole game. Generators use it for every value the caller leaves out. */
export interface ArtStyle {
  name: string;
  medium?: 'pixel' | 'painted';
  /** Every pixel sprite is moved to these colors after each change */
  palette?: string[];
  outline?: 'none' | 'black' | 'selective';
  shading?: 'flat' | 'cel' | 'hue-shifted' | 'dithered';
  perspective?: PixelPerspective;
  directions?: 1 | 4 | 8;
  /** Screen size of one art pixel, equal for all sprites */
  displayScale?: number;
  sizes?: { character?: number; item?: number; tile?: number; vfx?: number; painted?: number };
  /** For sprites rendered from 3D models */
  camera?: { elevation?: number; look?: DrawingLook; brightness?: number };
  /** Added to AI image prompts */
  notes?: string;
}

export interface PredatorProject {
  version: '1.0.0' | '2.0.0' | '3.0.0';
  revision?: number;
  name: string;
  filePath?: string;
  activePageId: string;
  pages: DocumentPage[];
  nodes: Record<string, SceneNode>;
  tokens: DesignToken[];
  fonts?: ProjectFontAsset[];
  assets?: Record<string, ProjectImageAsset>;
  subtitleStyle?: SubtitleStyle;
  sequence?: SequenceEntry[];
  artStyle?: ArtStyle;
  updatedAt: string;
}

export interface McpLogEntry {
  id: string;
  timestamp: string;
  tool: string;
  summary: string;
  status: 'ok' | 'error';
}

export interface BridgeRequest {
  requestId: string;
  action: string;
  payload?: Record<string, unknown>;
}

export interface BridgeResponse {
  requestId: string;
  ok: boolean;
  data?: unknown;
  error?: string;
  progress?: { percent: number; message: string };
}

export const BRIDGE_PORT = 47831;
