import type { THexobject } from '../../abstraction/hexobject-abstraction';

interface HeldToken {
  token: THexobject;
  holds: number;
}

export class TokenIdTakenError extends Error {
  readonly code = 'TOKEN_ID_TAKEN';

  constructor(readonly id: string) {
    super(`Token id ${id} is already held by another token`);
    this.name = 'TokenIdTakenError';
  }
}

export class TokenRegistry {
  private readonly held = new Map<string, HeldToken>();

  get size(): number {
    return this.held.size;
  }

  get(id: string): THexobject | null {
    return this.held.get(id)?.token ?? null;
  }

  ids(): string[] {
    return [...this.held.keys()];
  }

  accepts(token: THexobject): boolean {
    const held = this.held.get(token.id);
    return !held || held.token === token;
  }

  hold(token: THexobject): string {
    if (!this.accepts(token)) throw new TokenIdTakenError(token.id);
    const held = this.held.get(token.id);
    if (held) held.holds += 1;
    else this.held.set(token.id, { token, holds: 1 });
    return token.id;
  }

  release(id: string): void {
    const held = this.held.get(id);
    if (!held) return;
    held.holds -= 1;
    if (held.holds <= 0) this.held.delete(id);
  }
}
