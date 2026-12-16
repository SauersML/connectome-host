import { AutobiographicalStrategy, ContextManager } from '@animalabs/context-manager';

const MODEL = { complete: async () => ({ stopReason: 'end_turn', content: [{ type: 'text', text: 'x' }] }) } as never;

/** context-manager's default topology policy, 'reject', refuses at open a
 *  summary whose leaves aren't contiguous in store order. */
export async function makeStore(path: string, namespace: string, crossed: boolean): Promise<void> {
  const seed = new AutobiographicalStrategy({ adaptiveResolution: true, hierarchical: true, autoTickOnNewMessage: false });
  const manager = await ContextManager.open({ path, namespace, strategy: seed, membrane: MODEL });
  const ids: string[] = [];
  for (let i = 0; i < 40; i++) {
    ids.push(manager.addMessage(i % 2 ? 'agent' : 'user', [{ type: 'text', text: `message ${i} ` + 'w '.repeat(20) }]));
  }
  if (crossed) {
    const summary = (id: string, level: number, sourceIds: string[], first: string, last: string, mergedInto?: string) => ({
      id, level, content: `s ${id}`, tokens: 50, sourceLevel: level - 1, sourceIds,
      sourceRange: { first, last }, created: 1, ...(mergedInto ? { mergedInto } : {}),
    });
    const slice = (a: number, b: number) => ids.slice(a, b + 1);
    const internals = seed as unknown as { store: { setStateJson(id: string, value: unknown): void }; summariesStateId: string };
    internals.store.setStateJson(internals.summariesStateId, [
      summary('L1-stray', 1, slice(3, 3), ids[3]!, ids[3]!, 'L2-x'),
      summary('L1-a', 1, slice(4, 13), ids[4]!, ids[13]!),
      summary('L1-c', 1, slice(24, 33), ids[24]!, ids[33]!, 'L2-x'),
      summary('L2-x', 2, ['L1-stray', 'L1-c'], ids[3]!, ids[33]!),
    ]);
  }
  manager.close();
}
