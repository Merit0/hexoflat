import { Complexity } from '../../enums/complexity';
import HexMapModel from '../models/hex-map-model';
import { IHexMapPlacement } from '../../abstraction/hex-map-placement';
import { GameBoards } from '../../world/game-boards';

interface IHexMapBuilder {
  name(mapName: string): this;
  complexity(mapComplexity: Complexity): this;
  width(mapWidth: number): this;
  height(height: number): this;
  config(mapTilesConfig: IHexMapPlacement[]): this;
}

interface HexMapDraft {
  name: string;
  complexity: Complexity;
  width: number;
  height: number;
  config: IHexMapPlacement[];
}

const emptyDraft = (): HexMapDraft => ({
  name: '',
  complexity: Complexity.NORMAL,
  width: 0,
  height: 0,
  config: [],
});

export class HexMapBuilder implements IHexMapBuilder {
  private draft: HexMapDraft = emptyDraft();

  constructor(private readonly game: GameBoards = new GameBoards()) {}

  public name(mapName: string): this {
    this.draft.name = mapName;

    return this;
  }

  public complexity(mapComplexity: Complexity): this {
    this.draft.complexity = mapComplexity;

    return this;
  }

  public width(mapWidth: number): this {
    this.draft.width = mapWidth;

    return this;
  }

  public height(mapHeight: number): this {
    this.draft.height = mapHeight;

    return this;
  }

  public config(mapTilesConfig: IHexMapPlacement[]): this {
    this.draft.config = mapTilesConfig;

    return this;
  }

  build(): HexMapModel {
    const map = new HexMapModel(this.game.tokens);

    map.name = this.draft.name;
    map.tokenIds = { boardId: this.draft.name || 'builder', next: 1 };
    map.complexity = this.draft.complexity;
    map.width = this.draft.width;
    map.height = this.draft.height;
    map.config = this.draft.config;
    map.generateTiles();
    if (!map.tiles.length) throw new Error('Tiles were not generated.');

    this.draft = emptyDraft();

    return map;
  }
}
