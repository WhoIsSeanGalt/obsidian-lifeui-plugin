/**
 * Safely extract a string from an unknown frontmatter value.
 * Numbers and booleans are coerced to string; everything else returns ''.
 */
export function fmStr(val: unknown): string {
	if (typeof val === 'string') return val;
	if (typeof val === 'number' || typeof val === 'boolean') return String(val);
	return '';
}
