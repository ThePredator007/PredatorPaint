import { describe, expect, it } from 'vitest';
import { useEditorStore } from '../src/renderer/store/editorStore';
import { compileSceneToDrawList } from '../src/renderer/engine/sceneDrawList';

describe('v3.1 Item 4: Rich SubtitleStyle, Top/Bottom Position, Background Modes & Typewriter Reveal', () => {
  it('merges project and shot subtitleStyle, positions at top, wraps lines, fades in/out, and reveals via typewriter', () => {
    const store = useEditorStore.getState();
    store.newProject('Subtitle Styling Test');
    store.ensureTimeline();
    store.updateTimelineConfig({ fps: 24, totalFrames: 48 });

    store.batchUpsertNodes([
      { id: 'stage', name: 'Stage', type: 'frame', x: 0, y: 0, width: 1920, height: 1080 },
    ]);

    store.setProjectSubtitleStyle({
      fontFamily: 'PredatorRune',
      fontSize: 32,
      textColor: '#fef08a',
      strokeColor: '#451a03',
      strokeWidth: 3,
      backgroundMode: 'none',
      position: 'top',
      margin: 42,
      maxWidth: 600,
    });

    const fullText = 'Gece hasadı başladığında tarladaki fener sönmeyecek.';
    store.upsertStoryShot({
      id: 'shot-1',
      name: 'Intro Typewriter',
      startFrame: 0,
      endFrame: 47,
      speaker: 'ANLATICI',
      subtitle: fullText,
      style: {
        typewriter: true,
        charsPerSecond: 24, // 1 char per frame @ 24fps!
        fadeInFrames: 4,
        fadeOutFrames: 6,
      },
    });

    const proj = useEditorStore.getState().project;

    // Frame 1: early fade-in + only 2 characters revealed via typewriter, positioned at top (margin=42)!
    const dlF1 = compileSceneToDrawList(proj.nodes['stage'], proj, { animationFrame: 1, includeSubtitles: true });
    expect(dlF1.subtitle).toBeDefined();
    expect(dlF1.subtitle!.fontFamily).toBe('PredatorRune');
    expect(dlF1.subtitle!.backgroundMode).toBe('none');
    expect(dlF1.subtitle!.position).toBe('top');
    expect(dlF1.subtitle!.boxY).toBe(42);
    expect(dlF1.subtitle!.opacity).toBeCloseTo(0.25, 2);
    expect(dlF1.subtitle!.subtitle.length).toBe(2);

    // Frame 30: full opacity, wrapped across >= 2 lines within maxWidth=600
    const dlF30 = compileSceneToDrawList(proj.nodes['stage'], proj, { animationFrame: 30, includeSubtitles: true });
    expect(dlF30.subtitle!.opacity).toBe(1);
    expect(dlF30.subtitle!.subtitle.length).toBe(31);
    expect(dlF30.subtitle!.lines.length).toBeGreaterThanOrEqual(2);
  });
});
