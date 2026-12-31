import { describe, expect, it } from 'vitest';
import { compareText, studyText, type Comparison, type Study } from '../mcp-server/src/referenceText';

const color = { color: '#532729', design: '#411e22', share: 0.07, from: 0.2, to: 0.7 };
const same: Comparison = { shape: 0.9, colors: 1, note: null, figures: 1, light: [40, 42], neck: [0.2, 0.2], aspect: [0.5, 0.5], widths: [], missing: [], extra: [] };

describe('v6.6 character from a reference picture', () => {
  it('says which value to write for a seen color and warns about bad backgrounds', () => {
    const study: Study = { figures: [[0, 0, 0.5, 1], [0.5, 0, 1, 1]], note: 'The background is not plain', aspect: 0.8, neck: 0.2, widths: [0.1], colors: [color], points: [{ at: [0.5, 0.5], color: '#ffffff', design: '#d0d4da' }] };
    const text = studyText(study);
    expect(text).toContain('Warning: The background is not plain');
    expect(text).toContain('2 figures');
    expect(text).toContain('seen #532729, write #411e22, 7% of the figure, 20-70% from the top');
    expect(text).toContain('Point [0.5, 0.5]: seen #ffffff, write #d0d4da');
  });

  it('turns differences into corrections in the right direction', () => {
    const text = compareText({ ...same, light: [22, 37], neck: [0.25, 0.2], widths: [{ from: 0.2, to: 0.3, reference: 0.4, character: 0.6 }], missing: [{ ...color, have: 0, nearest: '#222222', off: 20 }] });
    expect(text).toContain('lighter than the reference');
    expect(text).toContain('darken the large areas');
    expect(text).toContain('raise headSize by about 25%');
    expect(text).toContain('20-30% from the top: too wide here');
    expect(text).toContain('Missing color #532729');
    expect(text).toContain('Write #411e22');
  });

  it('does not take a sword for a neck, and says when nothing is left to correct', () => {
    expect(compareText({ ...same, neck: [0.41, 0.17] })).not.toContain('headSize');
    expect(compareText({ ...same, shape: 0.5, widths: [{ from: 0.2, to: 0.3, reference: 0.4, character: 0.6 }] })).not.toContain('too wide'); // another pose
    expect(compareText(same)).toContain('No measurable difference left');
  });
});
