/* Shared public-image URL resolver for the POS catalog.
 * Keeps Storage bucket and URL handling consistent across product, deal,
 * and deal-choice cards. This does not change bucket visibility or access. */
(function(root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.FlameChickPosMedia = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function() {
  'use strict';

  const ALLOWED_ROOTS = new Set(['products', 'categories', 'deals', 'images']);
  const ALLOWED_EXTENSIONS = /\.(?:jpe?g|png|webp)$/i;

  function getPublicUrl(path, options) {
    options = options || {};
    const value = String(path == null ? '' : path).trim();
    if (!value) return '';

    // Preserve a fully-qualified HTTPS image URL, as the Website renderer does,
    // but never allow credentials or non-HTTPS active content.
    if (/^https:\/\//i.test(value)) {
      try {
        const parsed = new URL(value);
        if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return '';
        return parsed.href;
      } catch (_) {
        return '';
      }
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.indexOf('\\') >= 0) return '';

    const relative = value.replace(/^\/+/, '');
    const segments = relative.split('/');
    if (segments.length < 2 || segments.some(segment =>
      !segment || segment === '.' || segment === '..' || /[?#]/.test(segment)
    )) return '';
    if (!ALLOWED_ROOTS.has(segments[0].toLowerCase())) return '';
    if (!ALLOWED_EXTENSIONS.test(segments[segments.length - 1])) return '';

    const supabaseUrl = String(options.supabaseUrl || 'https://adkrxfnawdiljhjaavnj.supabase.co').replace(/\/+$/, '');
    const bucket = String(options.bucket || 'flame-chick-media').trim();
    if (!/^https:\/\//i.test(supabaseUrl) || !/^[A-Za-z0-9_-]+$/.test(bucket)) return '';

    try {
      const base = new URL(supabaseUrl);
      if (base.protocol !== 'https:' || base.username || base.password) return '';
      const encodedPath = segments.map(segment => encodeURIComponent(segment)).join('/');
      return base.origin + '/storage/v1/object/public/' + encodeURIComponent(bucket) + '/' + encodedPath;
    } catch (_) {
      return '';
    }
  }

  return { getPublicUrl };
});
