import type { ParsedPage } from './llamaparse';

export interface RawChunk {
  page: number | null;
  heading: string | null;
  text: string;
}

const TARGET_CHARS = 1100;
const MAX_CHARS = 2000;
const OVERLAP_CHARS = 180;
const MIN_CHARS = 40;

const HEADING_RE = /^(#{1,6})\s+(.*)$/;
const STARTS_WITH_HEADING_RE = /^#{1,6}\s/;
const IMAGE_RE = /^!\[[^\]]*\]\([^)]*\)\s*$/;

/**
 * Markdown-aware chunker.
 * Sections are flushed at every heading so each chunk keeps a truthful
 * breadcrumb. Oversized sections split on sentence boundaries; consecutive
 * chunks carry a short overlap so a clause is never severed.
 */
export function chunkMarkdownPages(pages: ParsedPage[]): RawChunk[] {
  const chunks: RawChunk[] = [];
  const headingStack: string[] = [];

  const breadcrumb = () => headingStack.filter(Boolean).join(' › ') || null;

  const pushChunk = (text: string, heading: string | null, page: number) => {
    const trimmed = text.trim();
    if (trimmed.replace(/\s/g, '').length < MIN_CHARS) return;
    const startsWithHeading = STARTS_WITH_HEADING_RE.test(trimmed);
    const previous = chunks[chunks.length - 1];
    const overlap = previous && !startsWithHeading ? overlapOf(previous.text) : '';
    chunks.push({ page, heading, text: overlap ? `${overlap}\n\n${trimmed}` : trimmed });
  };

  for (const page of pages) {
    let buffer: string[] = [];
    let bufferHeading: string | null = null;
    let bufferPage = page.page;

    const flush = () => {
      const text = buffer.join('\n').trim();
      buffer = [];
      if (!text) return;
      for (const piece of splitOversized(text)) pushChunk(piece, bufferHeading, bufferPage);
    };

    for (const rawLine of page.markdown.split('\n')) {
      const line = rawLine.replace(/\s+$/g, '');
      const headingMatch = line.match(HEADING_RE);

      if (headingMatch) {
        flush();
        const level = headingMatch[1].length;
        headingStack[level - 1] = headingMatch[2].replace(/[*_`]/g, '').trim();
        headingStack.length = level;
        bufferHeading = breadcrumb();
        bufferPage = page.page;
        buffer.push(line);
        continue;
      }

      if (IMAGE_RE.test(line.trim())) continue;

      if (!buffer.length) {
        bufferHeading = breadcrumb();
        bufferPage = page.page;
      }
      buffer.push(line);
      if (buffer.join('\n').length >= TARGET_CHARS) flush();
    }

    flush();
  }

  return chunks;
}

function overlapOf(text: string): string {
  const tail = text.slice(-OVERLAP_CHARS * 2);
  const sentenceStart = tail.search(/[.!?]\s+[A-Z(]/);
  const slice = sentenceStart >= 0 ? tail.slice(sentenceStart + 2) : tail.slice(-OVERLAP_CHARS);
  return slice.trim().slice(0, OVERLAP_CHARS * 2);
}

function splitOversized(text: string): string[] {
  if (text.length <= MAX_CHARS) return [text];
  const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z(“"(\[])/);
  const pieces: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    if (current.length + sentence.length + 1 > MAX_CHARS && current.length >= MIN_CHARS * 4) {
      pieces.push(current.trim());
      current = '';
    }
    current += (current ? ' ' : '') + sentence;
  }
  if (current.trim()) pieces.push(current.trim());
  return pieces;
}
