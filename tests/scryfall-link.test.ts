import { scryfallCardLink } from '@/lib/f2f/links';

describe('Scryfall print links', () => {
  it('links a print by its set and number', () => {
    expect(scryfallCardLink('m3c', '213')).toBe('https://scryfall.com/card/m3c/213');
    expect(scryfallCardLink('mul', '144z', 'en')).toBe('https://scryfall.com/card/mul/144z');
  });

  it('adds the print’s own language when it isn’t English', () => {
    expect(scryfallCardLink('ps11', '143', 'es')).toBe('https://scryfall.com/card/ps11/143/es');
    expect(scryfallCardLink('war', '1★', 'ja')).toBe(`https://scryfall.com/card/war/${encodeURIComponent('1★')}/ja`);
  });
});
