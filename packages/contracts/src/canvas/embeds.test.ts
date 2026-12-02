import { describe, expect, it } from 'vitest';

import { normalizeUserUrl, parseVideoEmbed, videoEmbedUrl } from '../index.js';

describe('parseVideoEmbed', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10', 'dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ?si=abc', 'dQw4w9WgXcQ'],
    ['https://m.youtube.com/shorts/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
  ])('recognizes YouTube URL %s', (url, id) => {
    expect(parseVideoEmbed(url)).toEqual({ provider: 'youtube', videoId: id });
  });

  it('recognizes Vimeo and Loom', () => {
    expect(parseVideoEmbed('https://vimeo.com/76979871')).toEqual({
      provider: 'vimeo',
      videoId: '76979871',
    });
    expect(parseVideoEmbed('https://vimeo.com/channels/staffpicks/76979871')).toEqual({
      provider: 'vimeo',
      videoId: '76979871',
    });
    expect(parseVideoEmbed('https://www.loom.com/share/0123456789abcdef0123456789abcdef')).toEqual({
      provider: 'loom',
      videoId: '0123456789abcdef0123456789abcdef',
    });
  });

  it('rejects look-alike hosts, bad ids and other schemes', () => {
    expect(parseVideoEmbed('https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseVideoEmbed('https://www.youtube.com/watch?v=short')).toBeNull();
    expect(parseVideoEmbed('javascript:alert(1)')).toBeNull();
    expect(parseVideoEmbed('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseVideoEmbed('not a url')).toBeNull();
  });

  it('derives iframe URLs from the provider and id only', () => {
    expect(videoEmbedUrl({ provider: 'youtube', videoId: 'dQw4w9WgXcQ' })).toBe(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0',
    );
  });
});

describe('normalizeUserUrl', () => {
  it('accepts http(s) URLs and adds a missing scheme', () => {
    expect(normalizeUserUrl(' https://example.com/a?b=1 ')).toBe('https://example.com/a?b=1');
    expect(normalizeUserUrl('example.com/docs')).toBe('https://example.com/docs');
  });

  it('rejects text, other schemes and hosts without a dot', () => {
    expect(normalizeUserUrl('hello world')).toBeNull();
    expect(normalizeUserUrl('notes')).toBeNull();
    expect(normalizeUserUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeUserUrl('ftp://example.com/file')).toBeNull();
  });
});
