import type { Article, Author } from "@/types/content";
import { ARTICLE_TYPE_META } from "@/lib/content/article-types";
import { citationParts, citationText, dayMonthYear, toBibtex, toRis, versionDate } from "@/lib/content/citation";
import { CopyCitation } from "./CopyCitation";

const linkClass = "text-ink underline decoration-accent underline-offset-2 hover:text-accent";

/**
 * Who checked the sources, the writer's interests, and how to cite the piece.
 * The first two lines appear only when the frontmatter has them: never fill
 * them in on someone's behalf.
 */
export function CiteBox({ article, authors }: { article: Article; authors: Author[] }) {
  const { sourcesChecked, interests } = article;
  const parts = citationParts(article, authors);
  const { citeNote } = ARTICLE_TYPE_META[article.articleType];
  const file = (type: string, body: string) => `data:${type};charset=utf-8,${encodeURIComponent(body)}`;

  return (
    <section aria-label="Cite this piece" data-pagefind-ignore="all" className="mt-12 text-sm text-ink-muted">
      {(sourcesChecked || interests) && (
        <dl className="mb-5 space-y-1">
          {sourcesChecked && (
            <div>
              <dt className="inline font-medium text-ink">Sources checked by: </dt>
              <dd className="inline">
                {sourcesChecked.by}, {dayMonthYear(sourcesChecked.date)}
              </dd>
            </div>
          )}
          {interests && (
            <div>
              <dt className="inline font-medium text-ink">Interests: </dt>
              <dd className="inline">{interests}</dd>
            </div>
          )}
        </dl>
      )}
      <div className="rounded-sm border border-line px-5 py-4">
        <h2 className="text-xs uppercase tracking-wider">Cite this</h2>
        <p className="mt-2 leading-relaxed text-ink [overflow-wrap:anywhere]">
          {parts.lead}
          <cite className="italic">{parts.title}</cite>
          {parts.tail}
          {parts.url}
        </p>
        {citeNote && <p className="mt-2">{citeNote}</p>}
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
          <span>Version: {dayMonthYear(versionDate(article))}</span>
          <CopyCitation text={citationText(article, authors)} />
          <a className={linkClass} download={`kakrat-${article.slug}.bib`} href={file("application/x-bibtex", toBibtex(article, authors))}>
            BibTeX
          </a>
          <a className={linkClass} download={`kakrat-${article.slug}.ris`} href={file("application/x-research-info-systems", toRis(article, authors))}>
            RIS
          </a>
        </div>
      </div>
    </section>
  );
}
