import type { THexobject } from '../../abstraction/hexobject-abstraction';

export type TokenLayer = 'TOP' | 'COVERED';

interface StoredToken {
  token: THexobject;
  cells: number;
}

export class TokenIdTakenError extends Error {
  readonly code = 'TOKEN_ID_TAKEN';

  constructor(
    readonly id: string,
    readonly layer: TokenLayer,
  ) {
    super(`Token id ${id} is already held by another ${layer} token on this board`);
    this.name = 'TokenIdTakenError';
  }
}

export class BoardTokenStore {
  private readonly layers: Record<TokenLayer, Map<string, StoredToken>> = {
    TOP: new Map(),
    COVERED: new Map(),
  };

  get(id: string, layer: TokenLayer): THexobject | null {
    return this.layers[layer].get(id)?.token ?? null;
  }

  byId(id: string): THexobject | null {
    return this.get(id, 'TOP') ?? this.get(id, 'COVERED');
  }

  ids(layer: TokenLayer): string[] {
    return [...this.layers[layer].keys()];
  }

  tokens(layer: TokenLayer): THexobject[] {
    return [...this.layers[layer].values()].map(({ token }) => token);
  }

  hold(layer: TokenLayer, token: THexobject): string {
    const stored = this.layers[layer].get(token.id);
    if (stored && stored.token !== token) throw new TokenIdTakenError(token.id, layer);
    if (stored) stored.cells += 1;
    else this.layers[layer].set(token.id, { token, cells: 1 });
    return token.id;
  }

  release(layer: TokenLayer, id: string): void {
    const stored = this.layers[layer].get(id);
    if (!stored) return;
    stored.cells -= 1;
    if (stored.cells <= 0) this.layers[layer].delete(id);
  }

  swap(layer: TokenLayer, heldId: string | null, next: THexobject | null): string | null {
    if (next && heldId === next.id && this.get(heldId, layer) === next) return heldId;
    if (heldId !== null) this.release(layer, heldId);
    return next ? this.hold(layer, next) : null;
  }
}
