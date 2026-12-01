import { useEffect, useRef, useState } from 'react';

/** The paste shortcut's modifier, as the keyboard shows it. */
export const PASTE_MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

/** The browser's name for a pasted screenshot or copied picture: "image.png". */
const GENERIC = /^image\.\w+$/i;

/**
 * Images from the clipboard. A screenshot or a picture copied from a page comes as "image.png": it's named by when it
 * was pasted ("Pasted at 21:04:33.png"), so several pastes tell apart. Copied files keep their own names.
 */
export function pastedPhotos(files: readonly File[], now = new Date()): File[] {
  const images = files.filter((f) => f.type.startsWith('image/'));
  const at = now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const generic = images.filter((f) => !f.name || GENERIC.test(f.name)).length;
  let k = 0;
  return images.map((f) => {
    if (f.name && !GENERIC.test(f.name)) return f;
    const ext = f.name.match(/\.(\w+)$/)?.[1] ?? f.type.slice('image/'.length).replace('jpeg', 'jpg');
    return new File([f], `Pasted at ${at}${generic > 1 ? ` (${++k})` : ''}.${ext}`, { type: f.type, lastModified: f.lastModified });
  });
}

/**
 * Photos dropped anywhere on the page, or pasted (Ctrl+V), while `on`: given to `add`. Returns whether photos are being
 * dragged over the page (the drop panel lights up). While `accept` is false (a dialog is open), a drop or paste does
 * nothing, but a dropped file still doesn't open in the tab in the dashboard's place.
 */
export function usePhotoDrop(on: boolean, accept: boolean, add: (files: File[]) => void): boolean {
  const [over, setOver] = useState(false);
  const latest = useRef({ accept, add });
  latest.current = { accept, add };
  useEffect(() => {
    if (!on) return;
    /** A drag started in the page (a thumbnail, a picture): not photos to add. */
    let inner = false;
    /** dragenter and dragleave come for every element crossed: counted, it's 0 once the drag left the page. */
    let depth = 0;
    const files = (e: DragEvent) => !inner && !!e.dataTransfer?.types.includes('Files');
    const reset = () => {
      inner = false;
      depth = 0;
      setOver(false);
    };
    const onStart = () => (inner = true);
    const onEnter = (e: DragEvent) => {
      if (!files(e)) return;
      depth++;
      if (latest.current.accept) setOver(true);
    };
    const onLeave = (e: DragEvent) => {
      if (!files(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setOver(false);
    };
    const onDragOver = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = latest.current.accept ? 'copy' : 'none';
    };
    const onDrop = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      reset();
      if (latest.current.accept) latest.current.add([...e.dataTransfer!.files].filter((f) => f.type.startsWith('image/')));
    };
    const onPaste = (e: ClipboardEvent) => {
      const data = e.clipboardData;
      if (!data || !latest.current.accept) return;
      let got = [...data.files];
      if (!got.length) got = [...data.items].flatMap((i) => (i.kind === 'file' ? [i.getAsFile()].filter((f): f is File => !!f) : []));
      const images = pastedPhotos(got);
      if (!images.length) return;
      e.preventDefault();
      latest.current.add(images);
    };
    window.addEventListener('dragstart', onStart);
    window.addEventListener('dragend', reset);
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('dragstart', onStart);
      window.removeEventListener('dragend', reset);
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('paste', onPaste);
      setOver(false);
    };
  }, [on]);
  return on && over;
}
