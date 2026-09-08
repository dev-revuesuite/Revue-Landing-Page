import 'server-only';
import { GoogleGenAI, Type } from '@google/genai';
import { z } from 'zod';
import { slugify } from '@/lib/utils';
import { assertArticleComplete } from './sanitize';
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
  'Revue is SaaS for creative agencies and in-house creative teams. It centralizes creative feedback, review, revisions, approvals, collaboration, and quality checks.',
  'Website: https://www.revuesuite.com/',
  'Write for US creative professionals: creative directors, designers, agency owners, account/project managers, marketing leaders, and in-house creative leads.',
  'VOICE: direct, confident, practical, lightly contrarian. Plain US English. Short punchy paragraphs. Grounded in real agency workflow.',
  'Never invent statistics, studies, or quotes. No corporate jargon, no fluff, no placeholder text.',
  'SEO: identify one primary keyword, secondary keywords, and long-tail phrases. Use the primary keyword in the first paragraph, at least one H2, meta_title, and meta_description. No keyword stuffing.',
  'LINKS: in the article body, include 2-4 <a href="https://www.revuesuite.com/"> links to that exact homepage URL only. Descriptive anchor text. Never invent paths like /features or /request-demo.',
  'content_html must be a FULL long-form article: 1500-2500 words. Incomplete or stub articles are invalid.',
  'Always return valid JSON that matches the requested schema, including excerpt.',
].join(' ');

function buildPrompt(row: SheetRow): string {
  return [
    'Write a complete, original, long-form SEO blog article for the Revue blog.',
    '',
    `TITLE: ${row.title}`,
    `KEYWORDS: ${row.keywords || '(infer relevant keywords)'}`,
    `CATEGORY: ${row.category || '(choose one)'}`,
    `TAGS: ${row.tags || '(infer 3–6)'}`,
    `EDITOR PROMPT: ${row.prompt.trim() || '(none)'}`,
    `NOTES: ${row.notes || '(none)'}`,
    '',
    'VOICE & STYLE:',
    '- Direct, confident, lightly contrarian. Plain US English.',
    '- Relatable situations: clients, feedback, revisions, approvals, version confusion, deadlines, quality issues.',
    '- Short <p> paragraphs. Use <ul><li> for lists.',
    '',
    'STRUCTURE:',
    '- Open with a hook that challenges a common assumption, then answer the search query.',
    '- Then the deeper operational problem, why the usual approach fails, and a better workflow.',
    '- Numbered deep-dive sections: <h2>1. ...</h2> <h2>2. ...</h2> <h2>3. ...</h2> with <h3> and lists where useful.',
    '- Include <h2>Where Revue Fits In</h2> that connects Revue to the problem (feedback, review, QC, approvals). Helpful, not salesy.',
    '- Inside the body, 2-4 links to https://www.revuesuite.com/ only (the homepage).',
    '- End with <h2>Final Thought</h2>.',
    '',
    'TECHNICAL REQUIREMENTS:',
    '- content_html must be 1500-2500 words. Write every section. Do not stop mid-sentence or mid-heading.',
    '- Put 3-5 FAQs only in the JSON faqs field. Do not put an FAQ section in content_html.',
    '- content_html uses ONLY: <h2> <h3> <p> <ul> <ol> <li> <blockquote> <strong> <em> <a> <table> <thead> <tbody> <tr> <th> <td> <code> <pre>.',
    '- No h1, html, head, body, img, script, or style. Start with a <p>, not an h1.',
    `- meta_title: <= ${META_TITLE_MAX} characters. meta_description: <= ${META_DESC_MAX} characters.`,
    '- focus_keyword, tags (3-6), slug (lowercase hyphenated).',
    '',
    'Return strictly the JSON object matching the schema.',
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

    const finishReason = String(response.candidates?.[0]?.finishReason ?? '');
    if (/MAX_TOKENS/i.test(finishReason)) {
      throw new Error('Gemini hit the output limit before finishing the article');
    }

    const text = response.text;
    if (!text) throw new Error('Empty response from Gemini');

    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error('Gemini returned invalid JSON');
    }

    const parsed = ArticleSchema.parse(json);
    assertArticleComplete(parsed.content_html);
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
