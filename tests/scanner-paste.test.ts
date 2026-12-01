import { pastedPhotos } from '@/features/scanner/ui/photo-drop';

const file = (name: string, type = 'image/png') => new File(['x'], name, { type });
const at = new Date(2026, 11, 1, 21, 4, 33);
const time = at.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });

describe('pasted photos', () => {
  it('names a pasted screenshot by when it was pasted', () => {
    const [p] = pastedPhotos([file('image.png')], at);
    expect(p.name).toBe(`Pasted at ${time}.png`);
    expect(p.type).toBe('image/png');
  });

  it('numbers several pasted at once, and keeps copied files’ own names', () => {
    const got = pastedPhotos([file('image.png'), file('IMG_2041.jpg', 'image/jpeg'), file('', 'image/jpeg')], at);
    expect(got.map((f) => f.name)).toEqual([`Pasted at ${time} (1).png`, 'IMG_2041.jpg', `Pasted at ${time} (2).jpg`]);
  });

  it('leaves out what is not a picture', () => {
    expect(pastedPhotos([file('notes.txt', 'text/plain')], at)).toEqual([]);
  });
});
