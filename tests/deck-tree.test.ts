import { countedCards } from '@/lib/decks/BoardCheckboxes';
import { buildDeckTree, filterTree, folderCardCount, folderCountedCount, folderIdsByPath, folderState, folderValues, NO_FOLDER_LABEL, setIncluded, type DeckTreeNode } from '@/lib/decks/tree';
import type { DeckCard, DeckCardsRow, DeckRow } from '@/lib/decks/types';

const deck = (id: string, name: string, folderPath: string, extra: Partial<DeckRow> = {}): DeckRow => ({
  id,
  publicId: `pub-${id}`,
  name,
  format: 'commander',
  visibility: 'unlisted',
  folderPath,
  lastUpdatedAt: '2026-01-01T00:00:00Z',
  createdAt: '2026-01-01T00:00:00Z',
  mainboardCount: 100,
  sideboardCount: 0,
  maybeboardCount: 0,
  commanders: [],
  publicUrl: `https://moxfield.com/decks/pub-${id}`,
  firstSeenAt: 0,
  isNew: false,
  ...extra,
});

const DECKS = [
  deck('a', 'Zombies', 'Collection'),
  deck('b', 'Final Fantasy 10', 'Collection/Final Fantasy'),
  deck('c', 'Final Fantasy 9', 'Collection/Final Fantasy'),
  deck('d', 'Copy 1', 'Utils/Copy'),
  deck('e', 'Loose deck', ''),
  deck('f', 'Ezuri elves', 'Ideas', { commanders: ['Ezuri, Claw of Progress'] }),
];

const labels = (nodes: DeckTreeNode[]) => nodes.map((n) => n.label);

describe('Deck tree', () => {
  const tree = buildDeckTree(DECKS);

  it('nests folders by path, folders first, "(No folder)" last', () => {
    expect(labels(tree)).toEqual(['Collection', 'Ideas', 'Utils', NO_FOLDER_LABEL]);
    const collection = tree[0];
    // A folder can hold subfolders and decks at once.
    expect(labels(collection.children!)).toEqual(['Final Fantasy', 'Zombies']);
    // Natural sort: 9 before 10.
    expect(labels(collection.children![0].children!)).toEqual(['Final Fantasy 9', 'Final Fantasy 10']);
    expect(collection.deckIds.sort()).toEqual(['a', 'b', 'c']);
    // "Utils" only exists through "Utils/Copy".
    expect(tree[2].children![0]).toMatchObject({ label: 'Copy', path: 'Utils/Copy', deckIds: ['d'] });
    expect(tree[3].deckIds).toEqual(['e']);
    expect(folderValues(tree)).toEqual(['folder:Collection', 'folder:Collection/Final Fantasy', 'folder:Ideas', 'folder:Utils', 'folder:Utils/Copy', 'folder:/none']);
  });

  it('derives folder checkboxes from the exclusion list', () => {
    const ids = tree[0].deckIds;
    expect(folderState(ids, new Set())).toBe('all');
    expect(folderState(ids, new Set(['b']))).toBe('some');
    expect(folderState(ids, new Set(ids))).toBe('none');
    // Unchecking a folder excludes its decks; a deck added later is included (not in the list).
    const excluded = setIncluded(new Set(), ids, false);
    expect([...excluded].sort()).toEqual(['a', 'b', 'c']);
    const withNew = buildDeckTree([...DECKS, deck('g', 'New one', 'Collection')]);
    expect(folderState(withNew[0].deckIds, excluded)).toBe('some');
    expect([...setIncluded(excluded, ['a'], true)].sort()).toEqual(['b', 'c']);
  });

  it('filters by deck, commander and folder names', () => {
    expect(labels(filterTree(tree, 'fantasy 9'))).toEqual(['Collection']);
    const ff = filterTree(tree, 'fantasy 9')[0];
    expect(ff.deckIds).toEqual(['c']);
    expect(filterTree(tree, 'ezuri')[0]).toMatchObject({ label: 'Ideas', deckIds: ['f'] });
    // Matching a folder keeps everything in it.
    expect(filterTree(tree, 'utils')[0].deckIds).toEqual(['d']);
    expect(filterTree(tree, 'nothing like this')).toEqual([]);
    expect(filterTree(tree, '  ')).toBe(tree);
  });

  it("counts a folder's cards over its decks, below it too", () => {
    const counted = [deck('a', 'A', 'Collection', { cardCount: 100 }), deck('b', 'B', 'Collection/Final Fantasy', { cardCount: 60 }), deck('c', 'C', 'Collection/Final Fantasy')];
    const byId = new Map(counted.map((d) => [d.id, d]));
    const [collection] = buildDeckTree(counted);
    // c isn't read yet: it counts for nothing.
    expect(folderCardCount(collection.deckIds, byId)).toBe(160);
    expect(folderCardCount(collection.children![0].deckIds, byId)).toBe(60);
    expect(folderCardCount(['c'], byId)).toBeUndefined();
  });

  it('counts each deck’s cards in the boards counted, and a folder’s over its decks read', () => {
    const card = (board: string, qty: number) => ({ board, qty }) as DeckCard;
    const rows = [
      { deckId: 'a', cards: [card('commanders', 1), card('mainboard', 99), card('maybeboard', 12)] },
      { deckId: 'b', cards: [card('mainboard', 60), card('sideboard', 15)] },
    ] as DeckCardsRow[];
    const counted = countedCards(rows, ['maybeboard', 'sideboard']);
    expect([...counted]).toEqual([
      ['a', 100],
      ['b', 60],
    ]);
    expect([...countedCards(rows, [])]).toEqual([
      ['a', 112],
      ['b', 75],
    ]);
    // c's cards weren't read: it counts for nothing.
    expect(folderCountedCount(['a', 'b', 'c'], counted)).toBe(160);
    expect(folderCountedCount(['c'], counted)).toBeUndefined();
  });

  it('finds folder ids by path: the folder list first (folders of folders too), then decks', () => {
    const ids = folderIdsByPath(
      [deck('a', 'A', 'Collection/Final Fantasy', { folderId: 'ff' }), deck('b', 'B', ' Utils / Copy ', { folderId: 'copy' }), deck('c', 'C', '')],
      [{ id: 'col', path: 'Collection' }, { id: 'ff2', path: 'Collection/Final Fantasy' }],
    );
    expect([...ids]).toEqual([
      ['Collection', 'col'],
      ['Collection/Final Fantasy', 'ff2'],
      // Paths as the tree writes them.
      ['Utils/Copy', 'copy'],
    ]);
  });
});
