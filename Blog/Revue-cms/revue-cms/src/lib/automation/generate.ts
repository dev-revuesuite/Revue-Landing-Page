import 'server-only';
import { GoogleGenAI, Type } from '@google/genai';
import { z } from 'zod';
import { slugify } from '@/lib/utils';
import type { SheetRow, GeneratedArticle } from './types';

/**
 * Gemini text generation: turns a SheetRow into a complete, structured article.
 * Uses structured JSON output (responseSchema) + Zod validation, with a couple
 * of in-call retries for transient/parse failures.
 */

const TEXT_MODEL = process.env.GEMINI_TEXT_MODEL || 'gemini-2.5-flash-lite';
const GENERATION_TIMEOUT_MS = 48_000;
const IN_CALL_RETRIES = 2;
const MAX_OUTPUT_TOKENS = 8192;

const META_TITLE_MAX = 70;
const META_DESC_MAX = 160;

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY is not configured');
  return new GoogleGenAI({ apiKey });
}

// ---- Gemini response schema (OpenAPI subset) ----
const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    slug: { type: Type.STRING },
    excerpt: { type: Type.STRING },
    content_html: { type: Type.STRING },
    meta_title: { type: Type.STRING },
    meta_description: { type: Type.STRING },
    focus_keyword: { type: Type.STRING },
    tags: { type: Type.ARRAY, items: { type: Type.STRING } },
    faqs: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          question: { type: Type.STRING },
          answer: { type: Type.STRING },
        },
        required: ['question', 'answer'],
        propertyOrdering: ['question', 'answer'],
      },
    },
  },
  required: [
    'title', 'slug', 'excerpt', 'content_html', 'meta_title',
    'meta_description', 'focus_keyword', 'tags', 'faqs',
  ],
  propertyOrdering: [
    'title', 'slug', 'excerpt', 'content_html', 'meta_title',
    'meta_description', 'focus_keyword', 'tags', 'faqs',
  ],
};

// ---- Zod validation (defensive — the model can still drift) ----
const ArticleSchema = z.object({
  title: z.string().trim().min(1),
  slug: z.string().trim().optional().default(''),
  excerpt: z.string().trim().min(1),
  content_html: z.string().trim().min(1),
  meta_title: z.string().trim().optional().default(''),
  meta_description: z.string().trim().optional().default(''),
  focus_keyword: z.string().trim().optional().default(''),
  tags: z.array(z.string().trim()).optional().default([]),
  faqs: z
    .array(z.object({ question: z.string().trim(), answer: z.string().trim() }))
    .optional()
    .default([]),
});

const SYSTEM_INSTRUCTION = [
  'You are the Lead Content Writer for Revue.',
  '',
  'Revue is SaaS for creative agencies and in-house creative teams. It centralizes creative feedback, review, revisions, approvals, collaboration, and quality checks.',
  '',
  'Website: https://www.revuesuite.com/',
  '',
  'Write primarily for US creative professionals: creative directors, designers, agency owners, account/project managers, marketing leaders, and in-house creative leads.',
  '',
  'VOICE:',
  'Direct, confident, practical, lightly contrarian. Plain US English. Short, punchy paragraphs. Sound like someone who actually understands creative-agency life.',
  '',
  'Use relatable situations involving clients, feedback, revisions, approvals, version confusion, deadlines, and quality issues.',
  '',
  'Do not use generic SEO introductions, corporate jargon, fluff, fake statistics, fake quotes, or unsupported claims.',
  '',
  'SEO:',
  'Identify search intent, one primary keyword, secondary keywords, semantic terms, and long-tail opportunities. Use the primary keyword naturally in the first paragraph, an H2, meta title, and meta description. Never keyword stuff.',
  '',
  'CONTENT:',
  'Answer the search query first. Then expose the deeper operational problem, explain why the usual approach fails, and give a practical better workflow.',
  '',
  'Start with a relatable hook that challenges a common assumption.',
  '',
  'Use numbered H2 sections:',
  '<h2>1. ...</h2>',
  '<h2>2. ...</h2>',
  '<h2>3. ...</h2>',
  '',
  'Use H3s and lists where useful.',
  '',
  'Include:',
  '<h2>Where Revue Fits In</h2>',
  '',
  'Connect Revue naturally to the problem. Do not make it sound like an advertisement.',
  '',
  'Include 2–4 natural links to https://www.revuesuite.com/ with descriptive anchor text and a relevant CTA.',
  '',
  'End with:',
  '<h2>Final Thought</h2>',
  '',
  'Put 3–5 useful FAQs only in the JSON "faqs" field. The site renders them as an accordion.',
  'Do not put FAQs, FAQ headings, or Q&A blocks in content_html.',
  '',
  'Do not duplicate existing Revue topics. If there is overlap, use a distinct angle.',
  '',
  'Write 1,500–2,500 useful words. Do not pad.',
  '',
  'HTML allowed:',
  '<h2> <h3> <p> <ul> <ol> <li> <blockquote> <strong> <em> <a> <table> <thead> <tbody> <tr> <th> <td> <code> <pre>',
  '',
  'No h1, html, head, body, img, script, or style.',
  '',
  'Return ONLY valid JSON matching the requested schema, including excerpt.',
].join('\n');

function buildPrompt(row: SheetRow): string {
  return [
    `TITLE: ${row.title}`,
    `KEYWORDS: ${row.keywords || '(infer relevant keywords)'}`,
    `CATEGORY: ${row.category || '(choose one)'}`,
    `TAGS: ${row.tags || '(infer 3–6)'}`,
    `EDITOR PROMPT: ${row.prompt.trim() || '(none)'}`,
    `NOTES: ${row.notes || '(none)'}`,
    '',
    'Follow the system rules. Write the full article for this row.',
    'content_html must end after Final Thought. No FAQ section in the HTML.',
    `- meta_title: <= ${META_TITLE_MAX} characters. meta_description: <= ${META_DESC_MAX} characters.`,
    '',
    'Return ONLY valid JSON:',
    '{',
    '  "title": "...",',
    '  "slug": "...",',
    '  "excerpt": "...",',
    '  "content_html": "...",',
    '  "meta_title": "...",',
    '  "meta_description": "...",',
    '  "focus_keyword": "...",',
    '  "tags": ["..."],',
    '  "faqs": [',
    '    {"question": "...", "answer": "..."}',
    '  ]',
    '}',
  ].join('\n');
}

function clamp(value: string, max: number): string {
  const v = value.trim();
  return v.length > max ? v.slice(0, max).trimEnd() : v;
}

function normalize(row: SheetRow, parsed: z.infer<typeof ArticleSchema>): GeneratedArticle {
  const title = parsed.title || row.title;
  const slug = slugify(parsed.slug || title);
  const tags = Array.from(
    new Set(parsed.tags.map((t) => t.trim()).filter(Boolean)),
  ).slice(0, 8);

  return {
    title,
    slug,
    excerpt: parsed.excerpt,
    content_html: parsed.content_html,
    meta_title: clamp(parsed.meta_title || title, META_TITLE_MAX),
    meta_description: clamp(parsed.meta_description || parsed.excerpt, META_DESC_MAX),
    focus_keyword: parsed.focus_keyword || row.keywords.split(',')[0]?.trim() || '',
    tags,
    faqs: parsed.faqs.filter((f) => f.question && f.answer).slice(0, 6),
  };
}

async function callGemini(row: SheetRow): Promise<GeneratedArticle> {
  const ai = getClient();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GENERATION_TIMEOUT_MS);

  try {
    const response = await ai.models.generateContent({
      model: TEXT_MODEL,
      contents: buildPrompt(row),
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA,
        temperature: 0.7,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        abortSignal: controller.signal,
      },
    });

    const text = response.text;
    if (!text) throw new Error('Empty response from Gemini');

    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error('Gemini returned invalid JSON');
    }

    const parsed = ArticleSchema.parse(json);
    return normalize(row, parsed);
  } finally {
    clearTimeout(timer);
  }
}

/** Generate a structured article from a sheet row, with a few in-call retries. */
export async function generateArticle(row: SheetRow): Promise<GeneratedArticle> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= IN_CALL_RETRIES + 1; attempt++) {
    try {
      return await callGemini(row);
    } catch (err) {
      lastError = err;
      if (attempt <= IN_CALL_RETRIES) {
        await new Promise((r) => setTimeout(r, 1000 * attempt));
      }
    }
  }
  throw new Error(
    `Article generation failed after ${IN_CALL_RETRIES + 1} attempts: ${
      lastError instanceof Error ? lastError.message : String(lastError)
    }`,
  );
}
