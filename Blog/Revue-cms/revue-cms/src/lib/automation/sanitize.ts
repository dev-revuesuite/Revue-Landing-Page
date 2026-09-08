import 'server-only';
import sanitizeHtml from 'sanitize-html';

/**
 * Allow-list sanitizer for AI-generated article HTML.
 *
 * The public article page renders `content_html` via dangerouslySetInnerHTML,
 * so every byte that reaches it must be cleaned here first. We keep only the
 * editorial tag set the blog's prose styles support, force safe link rels,
 * and discard everything else (text content is preserved).
 */

const ALLOWED_TAGS = [
  'h2', 'h3', 'p', 'ul', 'ol', 'li', 'blockquote',
  'strong', 'em', 'b', 'i', 'a',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'code', 'pre', 'br', 'hr',
];

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ALLOWED_TAGS,
  allowedAttributes: {
    a: ['href', 'title'],
    th: ['colspan', 'rowspan', 'scope'],
    td: ['colspan', 'rowspan'],
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesAppliedToAttributes: ['href'],
  // Drop disallowed tags entirely but keep their inner text.
  disallowedTagsMode: 'discard',
  // Demote stray headings into the supported range instead of losing them.
  transformTags: {
    h1: sanitizeHtml.simpleTransform('h2', {}),
    h4: sanitizeHtml.simpleTransform('h3', {}),
    h5: sanitizeHtml.simpleTransform('h3', {}),
    h6: sanitizeHtml.simpleTransform('h3', {}),
    a: (tagName, attribs) => {
      const href = attribs.href ?? '';
      const isExternal = /^https?:\/\//i.test(href);
      return {
        tagName: 'a',
        attribs: isExternal
          ? { ...attribs, target: '_blank', rel: 'nofollow noopener noreferrer' }
          : attribs,
      };
    },
  },
};

/** Clean AI HTML down to the safe editorial tag set. Returns trimmed HTML. */
export function sanitizeArticleHtml(dirty: string | null | undefined): string {
  if (!dirty) return '';
  return sanitizeHtml(dirty, OPTIONS).trim();
}

function plainText(cleanHtml: string): string {
  return cleanHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

/** True when the cleaned HTML carries real, renderable text content. */
export function hasMeaningfulContent(cleanHtml: string, minChars = 200): boolean {
  return plainText(cleanHtml).length >= minChars;
}

const MIN_ARTICLE_WORDS = 800;

/**
 * Reject truncated Gemini output before it can be published.
 * A finished article must include the required sections and not end mid-heading.
 */
export function assertArticleComplete(cleanHtml: string): void {
  const text = plainText(cleanHtml);
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words < MIN_ARTICLE_WORDS) {
    throw new Error(`Generated article is too short (${words} words) — likely truncated`);
  }

  const lower = cleanHtml.toLowerCase();
  if (!lower.includes('where revue fits in')) {
    throw new Error('Generated article is missing "Where Revue Fits In"');
  }
  if (!lower.includes('final thought')) {
    throw new Error('Generated article is missing "Final Thought"');
  }

  const trimmed = cleanHtml.trim();
  if (/<[a-z][^>]*$/i.test(trimmed) || /<h[23]>[^<]*$/i.test(trimmed)) {
    throw new Error('Generated article HTML looks truncated');
  }
}
