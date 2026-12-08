import type { THexobject } from '../../abstraction/hexobject-abstraction';
import { TokenIdTakenError, TokenRegistry } from './token-registry';

export type TokenLayer = 'TOP' | 'COVERED';

export class BoardTokenStore {
  private readonly layers: Record<TokenLayer, Map<string, number>> = {
    TOP: new Map(),
    COVERED: new Map(),
  };

  constructor(private _registry: TokenRegistry = new TokenRegistry()) {}

  get registry(): TokenRegistry {
    return this._registry;
  }

  get(id: string, layer: TokenLayer): THexobject | null {
    return this.layers[layer].has(id) ? this._registry.get(id) : null;
  }

  byId(id: string): THexobject | null {
    return this.get(id, 'TOP') ?? this.get(id, 'COVERED');
  }

  holds(id: string): boolean {
    return this.layers.TOP.has(id) || this.layers.COVERED.has(id);
  }

  ids(layer: TokenLayer): string[] {
    return [...this.layers[layer].keys()];
  }

  tokens(layer: TokenLayer): THexobject[] {
    return this.ids(layer).flatMap((id) => this._registry.get(id) ?? []);
  }

  hold(layer: TokenLayer, token: THexobject): string {
    this._registry.hold(token);
    this.layers[layer].set(token.id, (this.layers[layer].get(token.id) ?? 0) + 1);
    return token.id;
  }

  release(layer: TokenLayer, id: string): void {
    const cells = this.layers[layer].get(id);
    if (cells === undefined) return;
    if (cells <= 1) this.layers[layer].delete(id);
    else this.layers[layer].set(id, cells - 1);
    this._registry.release(id);
  }

  swap(layer: TokenLayer, heldId: string | null, next: THexobject | null): string | null {
    if (next && heldId === next.id && this.get(heldId, layer) === next) return heldId;
    if (heldId !== null) this.release(layer, heldId);
    return next ? this.hold(layer, next) : null;
  }

  moveTo(registry: TokenRegistry): void {
    if (registry === this._registry) return;
    const held = (['TOP', 'COVERED'] as const).flatMap((layer) =>
      [...this.layers[layer]].map(([id, cells]) => ({ token: this._registry.get(id)!, cells })),
    );
    const refused = held.find(({ token }) => !registry.accepts(token));
    if (refused) throw new TokenIdTakenError(refused.token.id);
    for (const { token, cells } of held)
      for (let cell = 0; cell < cells; cell += 1) {
        registry.hold(token);
        this._registry.release(token.id);
      }
    this._registry = registry;
  }
}
