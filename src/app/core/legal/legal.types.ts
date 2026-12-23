/** A legal document as generated from legal/<lang>/<doc>.md (see scripts/build-legal.mjs). */
export type LegalInline =
  | { t: 'text'; v: string }
  | { t: 'b'; v: string }
  /** href: `legal:<doc>` (another document), `mailto:` or `https:`. */
  | { t: 'a'; v: string; href: string };

export type LegalBlock =
  { type: 'h2'; text: string } | { type: 'p'; content: LegalInline[] } | { type: 'ul'; items: LegalInline[][] };

export interface LegalDocument {
  title: string;
  blocks: LegalBlock[];
}
