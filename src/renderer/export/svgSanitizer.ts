const VALID_SVG_PATH_CHAR = /^[MmLlHhVvCcSsQqTtAaZz0-9.,+\-\sEe]*$/;
const SAFE_COLOR_PATTERN =
  /^(#[0-9a-fA-F]{3,8}|rgba?\(\s*[\d.\s,%\/]+\)|hsla?\(\s*[\d.\s,deg%\/]+\)|transparent|none|currentColor|[a-zA-Z]{3,24})$/;

export function escapeXmlAttr(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeSvgNumber(value: unknown, fallback = 0): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Number(num.toFixed(4));
}

export function sanitizeSvgColor(color: unknown, fallback = '#ffffff'): string {
  if (typeof color !== 'string') return fallback;
  const trimmed = color.trim();
  if (!trimmed) return fallback;
  if (SAFE_COLOR_PATTERN.test(trimmed)) return trimmed;
  return fallback;
}

/**
 * Validates and sanitizes an SVG path `d` attribute string so malicious attributes or XML tags
 * can never break out of `d="..."`.
 */
export function sanitizeSvgPathData(d: unknown): string {
  if (typeof d !== 'string' || !d.trim()) return '';
  if (VALID_SVG_PATH_CHAR.test(d)) {
    return d.trim();
  }
  // Strip any disallowed characters (quotes, angle brackets, script payloads, etc.)
  return d.replace(/[^MmLlHhVvCcSsQqTtAaZz0-9.,+\-\sEe]/g, '').trim();
}

export function sanitizeSvgId(id: unknown): string {
  return String(id ?? 'id').replace(/[^a-zA-Z0-9_-]/g, '_');
}
