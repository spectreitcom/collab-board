import { extractMentions, stripMentions } from './mentions';

const a = '11111111-1111-4111-8111-111111111111';
const b = '22222222-2222-4222-8222-222222222222';

describe('mentions', () => {
  it('extracts unique ids in order', () => {
    expect(extractMentions(`hi <@${b}> and <@${a}> and <@${b}> again`)).toEqual([b, a]);
    expect(extractMentions('no mentions')).toEqual([]);
  });

  it('strips only ids that are not allowed and keeps the text', () => {
    const body = `hi <@${a}> and <@${b}>!`;
    expect(stripMentions(body, new Set([a]))).toBe(`hi <@${a}> and !`);
    expect(stripMentions(body, new Set([a, b]))).toBe(body);
    expect(stripMentions(body, new Set())).toBe('hi  and !');
  });
});
