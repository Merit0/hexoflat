import type { THexobject } from '../../abstraction/hexobject-abstraction';
import { TokenIdTakenError, type TokenRegistry } from './token-registry';

export type TokenLayer = 'TOP' | 'COVERED' | 'ACTOR';

export const TOKEN_LAYERS: readonly TokenLayer[] = ['TOP', 'COVERED', 'ACTOR'];

export class BoardNotLoadedError extends Error {
  readonly code = 'BOARD_NOT_LOADED';

  constructor() {
    super('The board is not loaded into a game; its tokens cannot be read');
    this.name = 'BoardNotLoadedError';
  }
}

export class BoardTokenStore {
  private readonly layers: Record<TokenLayer, Map<string, number>> = {
    TOP: new Map(),
    COVERED: new Map(),
    ACTOR: new Map(),
  };

  private _registry: TokenRegistry | null;

  constructor(registry: TokenRegistry) {
    this._registry = registry;
  }

  get registry(): TokenRegistry | null {
    return this._registry;
  }

  get loaded(): boolean {
    return this._registry !== null;
  }

  private loadedRegistry(): TokenRegistry {
    if (!this._registry) throw new BoardNotLoadedError();
    return this._registry;
  }

  get(id: string, layer: TokenLayer): THexobject | null {
    const registry = this.loadedRegistry();
    return this.layers[layer].has(id) ? registry.get(id) : null;
  }

  byId(id: string): THexobject | null {
    return this.get(id, 'TOP') ?? this.get(id, 'COVERED') ?? this.get(id, 'ACTOR');
  }

  holds(id: string): boolean {
    return TOKEN_LAYERS.some((layer) => this.layers[layer].has(id));
  }

  ids(layer: TokenLayer): string[] {
    return [...this.layers[layer].keys()];
  }

  tokens(layer: TokenLayer): THexobject[] {
    const registry = this.loadedRegistry();
    return this.ids(layer).flatMap((id) => registry.get(id) ?? []);
  }

  hold(layer: TokenLayer, token: THexobject): string {
    this.loadedRegistry().hold(token);
    this.layers[layer].set(token.id, (this.layers[layer].get(token.id) ?? 0) + 1);
    return token.id;
  }

  release(layer: TokenLayer, id: string): void {
    const registry = this.loadedRegistry();
    const cells = this.layers[layer].get(id);
    if (cells === undefined) return;
    if (cells <= 1) this.layers[layer].delete(id);
    else this.layers[layer].set(id, cells - 1);
    registry.release(id);
  }

  swap(layer: TokenLayer, heldId: string | null, next: THexobject | null): string | null {
    if (next && heldId === next.id && this.get(heldId, layer) === next) return heldId;
    if (heldId !== null) this.release(layer, heldId);
    return next ? this.hold(layer, next) : null;
  }

  private held(): { token: THexobject; cells: number }[] {
    const registry = this.loadedRegistry();
    return TOKEN_LAYERS.flatMap((layer) =>
      [...this.layers[layer]].map(([id, cells]) => ({ token: registry.get(id)!, cells })),
    );
  }

  moveTo(registry: TokenRegistry): void {
    if (registry === this._registry) return;
    const held = this.held();
    const refused = held.find(({ token }) => !registry.accepts(token));
    if (refused) throw new TokenIdTakenError(refused.token.id);
    for (const { token, cells } of held)
      for (let cell = 0; cell < cells; cell += 1) {
        registry.hold(token);
        this._registry!.release(token.id);
      }
    this._registry = registry;
  }

  unload(): void {
    if (!this._registry) return;
    for (const { token, cells } of this.held())
      for (let cell = 0; cell < cells; cell += 1) this._registry.release(token.id);
    this._registry = null;
  }
}
