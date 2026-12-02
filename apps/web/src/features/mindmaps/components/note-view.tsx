import Markdown, { type Components } from 'react-markdown';

const SAFE_URL = /^(https?:|mailto:)/i;

/** Only absolute http(s) and mailto links survive; everything else (relative, javascript:, data:, ...) becomes empty. */
function safeUrl(url: string): string {
  const trimmed = url.trim();
  return SAFE_URL.test(trimmed) ? trimmed : '';
}

const components: Components = {
  a: ({ node: _node, children, href, ...props }) => (
    <a {...props} href={href || undefined} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ),
  // Images never load (tracking pixels, mixed content): shown as a link to the image instead.
  img: ({ node: _node, src, alt }) => {
    const href = typeof src === 'string' ? safeUrl(src) : '';
    return (
      <a href={href || undefined} target="_blank" rel="noopener noreferrer">
        {alt || href || 'image'}
      </a>
    );
  },
};

/**
 * A topic note rendered from Markdown. Raw HTML is not interpreted (it is shown as text), links are restricted
 * to absolute http(s)/mailto and open in a new tab, and images are rendered as links.
 */
export function NoteView({ markdown }: { markdown: string }) {
  return (
    <div className="note-view text-sm leading-relaxed break-words [&_a]:text-primary [&_a]:underline [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:text-base [&_h2]:font-semibold [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1 [&_pre]:overflow-x-auto [&_pre]:rounded [&_pre]:bg-muted [&_pre]:p-2 [&_ul]:list-disc [&_ul]:pl-5">
      <Markdown urlTransform={safeUrl} components={components}>
        {markdown}
      </Markdown>
    </div>
  );
}
