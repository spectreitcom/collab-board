import { decodeEntities, parseHtmlMetadata } from './html-metadata';

describe('parseHtmlMetadata', () => {
  it('prefers Open Graph tags and resolves relative images', () => {
    const html = `<!doctype html><html><head>
      <title>Fallback title</title>
      <meta property="og:title" content="Board &amp; Co">
      <meta name='description' content='Plain description'>
      <meta content="OG description" property="og:description" />
      <meta property=og:site_name content=Example>
      <meta property="og:image" content="/images/card.png">
    </head><body><script>var x = "<meta property='og:title' content='Injected'>"</script></body></html>`;
    expect(parseHtmlMetadata(html, 'https://example.com/articles/1')).toEqual({
      title: 'Board & Co',
      description: 'OG description',
      siteName: 'Example',
      imageUrl: 'https://example.com/images/card.png',
    });
  });

  it('falls back to <title> and meta description, and drops non-http images', () => {
    const html = `<title>
      Hello   world </title><meta name="description" content="Desc"><meta property="og:image" content="javascript:alert(1)">`;
    expect(parseHtmlMetadata(html, 'https://example.com/')).toEqual({
      title: 'Hello world',
      description: 'Desc',
      siteName: '',
      imageUrl: null,
    });
  });

  it('limits lengths and strips control characters', () => {
    const long = 'x'.repeat(500);
    const { title } = parseHtmlMetadata(`<title>${long}\u0007</title>`, 'https://example.com/');
    expect(title).toHaveLength(300);
  });
});

describe('decodeEntities', () => {
  it('decodes named and numeric entities', () => {
    expect(decodeEntities('&lt;b&gt; &#39;x&#x27; &quot;&amp;&quot; &unknown;')).toBe(
      `<b> 'x' "&" &unknown;`,
    );
  });
});
