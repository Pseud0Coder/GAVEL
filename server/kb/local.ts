import { extractText, getDocumentProxy } from 'unpdf';
import type { ParsedPage } from './llamaparse';

/** Reads the text layer of a PDF on this server, so the document never leaves it. Scans have no text layer. */
export async function parseLocally(buffer: Buffer): Promise<{ pages: ParsedPage[] }> {
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const { text } = await extractText(pdf, { mergePages: false });
  const pages = text.map((markdown, i) => ({ page: i + 1, markdown })).filter((p) => p.markdown.trim());
  if (!pages.length) throw new Error('No readable text found. This looks like a scan; it needs one of the LlamaParse options.');
  return { pages };
}
