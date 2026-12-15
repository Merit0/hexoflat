export type TestQuestReward =
  | { kind: 'item'; itemKey: string; amount: number; token?: { id: string } }
  | { kind: 'will'; amount: number };

export interface TestQuestOffer {
  id: string;
  templateId: string;
  dayId: number;
  nameKey: string;
  descKey: string;
  goal: { unitKey: string; target: number };
  rewards: TestQuestReward[];
  expedition?: { steps: number; stepCost: number; backMultiplier: number };
}

export interface TestQuestBoard {
  dayId: number;
  refreshPrice: number;
  remaining: number | null;
  offers: TestQuestOffer[];
}

export interface TestHexCoordinates {
  columnIndex: number;
  rowIndex: number;
}

export interface TestDelveEntrance {
  status: 'FREE' | 'OPEN' | 'CLOSED';
  closedUntilDay?: number;
  recommendedCapacity: number;
}

export interface TestTileFraction {
  fx: number;
  fy: number;
}

export interface TestGridSize {
  width: number;
  height: number;
}

export interface TestHeroHealth {
  current: number;
  max: number;
}

export interface TestPortalPreview {
  ok: boolean;
  oneWay: boolean;
  reason: string | null;
}

export interface TestTokenAttribute {
  key: string;
  value: number;
}

export interface TestTokenSpec {
  type: string;
  tokenType: 'gloom' | 'idol' | 'spark';
  mapTier: 1 | 2 | 3 | 4;
  attributes?: TestTokenAttribute[];
  price?: number;
}

export interface TestItemToken {
  id: string;
  type: string;
  tokenType: string;
  price: number;
  attributes: TestTokenAttribute[];
  [field: string]: unknown;
}

export interface TestTrader {
  key: string;
  serial: number;
  trips: number;
  goods: ({
    key: string;
    amount: number;
    sold?: boolean;
    discountPercent?: number;
    wasted?: boolean;
    token?: TestItemToken;
  } | null)[];
  buyback: ({ key: string; amount: number; unitPrice: number; token?: TestItemToken } | null)[];
  uniqueBuyback: { token: TestItemToken; price: number; dayId: number }[];
  refreshPrice: number;
}

export interface TestTraderFixture {
  trader?: string;
  goods?: ({
    key: string;
    amount: number;
    sold?: boolean;
    discountPercent?: number;
    wasted?: boolean;
    token?: TestItemToken;
  } | null)[];
  buyback?: ({ key: string; amount: number; unitPrice: number } | null)[];
  trips?: number;
  listings?: ({ key: string; amount: number; unitPrice: number } | null)[];
}

export interface TestQuestFixture {
  active?: { questId: string; progress: number; state: 'active' | 'ready' }[];
  done?: Record<string, number>;
  dayOver?: true;
  uniqueReward?: true;
}

export interface TestQuests {
  active: { questId: string; progress: number; state: 'active' | 'ready' }[];
  done: Record<string, number>;
}

export interface TestTerrainHex {
  hex: TestHexCoordinates;
  terrain: string;
}

export interface TestQuestField {
  border: { hex: { columnIndex: number; rowIndex: number }; objectKey: string }[];
  terrain: TestTerrainHex[];
  fog: TestHexCoordinates[];
  exit?: TestHexCoordinates;
  phase: string;
  outcome: string | null;
  position: TestHexCoordinates;
  path: number[];
  pathHexes: TestHexCoordinates[];
  hintHex: TestHexCoordinates | null;
  chest: TestHexCoordinates | null;
  chestEmpty: boolean;
  ground: { hex: TestHexCoordinates; itemKey: string; quantity: number }[];
  stepCost: number;
  backCost: number;
  hexes: {
    hex: TestHexCoordinates;
    number: number | null;
    hint: boolean;
    footprint: boolean;
    step: { cost: number; back: boolean } | null;
  }[];
}

export interface TestGroundItem {
  coordinates: TestHexCoordinates;
  itemKey: string;
  quantity: number;
}

export interface TestChest {
  coordinates: TestHexCoordinates;
  state: 'full' | 'empty';
}

export interface TestHexRouteOptions {
  beside?: boolean;
  throughSquads?: boolean;
}

export interface TestServerToken {
  coordinates: TestHexCoordinates;
  locked: boolean;
}

export interface TestTokenRoute {
  marker: TestHexCoordinates;
  route: TestHexCoordinates[];
}

export interface TestFogTile {
  coordinates: TestHexCoordinates;
  distance: number;
  revealed: boolean;
}

export interface HexoflatTestApi {
  prepareShieldStrike(openDirections?: boolean): Promise<void>;
  prepareTrophyTarget(): Promise<void>;
  prepareCritTarget(): Promise<void>;
  forceUniqueDrops(): Promise<void>;
  getBattleUniqueItems(): {
    columnIndex: number;
    rowIndex: number;
    tokenId: string;
    uniqueKey: string | null;
    tokenType: string;
    tier: string;
    light: string | null;
  }[];
  getLastBattleStrike(): {
    critical: boolean;
    damageBeforeBlock: number;
    damageDealt: number;
  } | null;
  getBattleTrophy(): {
    corpses: { id: string; bonus: number }[];
    items: {
      hex: TestHexCoordinates;
      itemKey: string;
      amount: number;
      token?: TestItemToken;
    }[];
  } | null;
  getHarvest(): {
    wood: number;
    stone: number;
    counts: Partial<Record<string, number>>;
    pending: (TestHexCoordinates & { type: string; bonus: number })[];
  };
  grantWillToken(bonus: number, mapTier?: TestTokenSpec['mapTier']): Promise<TestItemToken>;
  grantLegacyDeftHandsToken(bonus: number): Promise<TestItemToken>;
  grantLegacySightToken(bonus: number): Promise<TestItemToken>;
  grantLegacySmartStepToken(every: number): Promise<TestItemToken>;
  grantLegacyWisdomToken(bonus: number): Promise<TestItemToken>;
  getPaidSteps(): number;
  findWorldStep(): TestHexCoordinates | null;
  getFogTiles(center: TestHexCoordinates): TestFogTile[];
  findFogStep(): TestHexCoordinates | null;
  getKnowledge(): {
    current: number;
    capacity: number;
    status: string | null;
    index: number;
    options: number[];
    answer: number | null;
    lastAward: number;
  } | null;
  prepareKnowledgeWorld(current: number, locationKey?: string): Promise<void>;
  setWill(current: number): void;
  setSkillRank(skillId: string, rank: number): void;
  isSquadAt(coordinates: TestHexCoordinates): boolean;
  getWillSlotKey(): string;
  getKnowledgeRules(): { startingWill: number; capacity: number };
  isBoardReady(): boolean;

  isHeroMoving(): boolean;
  getHeroCoordinates(): TestHexCoordinates | null;

  getTileFraction(coordinates: TestHexCoordinates): TestTileFraction;

  getNeighbors(coordinates: TestHexCoordinates): TestHexCoordinates[];
  countExistingNeighbours(coordinates: TestHexCoordinates): number;

  getDistance(from: TestHexCoordinates, to: TestHexCoordinates): number;

  getTileHexobjectKey(coordinates: TestHexCoordinates): string | null;

  getExitTile(side: 'N' | 'S' | 'W' | 'E'): TestHexCoordinates | null;

  getImpassableTerrain(): TestTerrainHex[];
  isTileImpassableTerrain(coordinates: TestHexCoordinates): boolean;

  getHeroHealth(): TestHeroHealth;

  getInventoryItemKeys(): string[];

  getInventoryItemIdByKey(key: string): string | null;
  getInventoryItemIdByTokenId(tokenId: string): string | null;

  getGridSize(): TestGridSize;

  isToolUsed(): boolean;

  logTestEvents(count: number): void;

  getToolHoverCoordinates(): TestHexCoordinates | null;

  getCurrentLocationKey(): string;

  findTilesWithKey(key: string): TestHexCoordinates[];
  findTilesWithKeyIn(locationKey: string, key: string): TestHexCoordinates[];
  getRenderStats(): TestRenderStats;
  getDelveEntrances(): Record<string, TestDelveEntrance>;
  getSecretPathChoices(): { at: TestHexCoordinates; value: number; hint: boolean }[];
  findDelveStepOnServer(): Promise<TestHexCoordinates>;
  findSafeDelveStepOnServer(to: TestHexCoordinates): Promise<TestHexCoordinates | null>;
  pinDelveSeed(seed: string): Promise<void>;
  solveDelveEntryPuzzle(): Promise<void>;
  findTilesWithKeyOnServer(key: string): Promise<TestServerToken[]>;
  getHeldMapId(): string | null;

  getInventoryItemAmount(key: string): number;
  grantInventoryItem(key: string, amount: number): void;
  grantTokenItem(spec: TestTokenSpec): Promise<TestItemToken>;
  grantUniqueTokenItem(uniqueKey: string): Promise<TestItemToken>;
  getInventoryToken(tokenId: string): TestItemToken | null;
  getStash(): ({ key: string; amount: number; id: string } | null)[];
  getBag(): ({ key: string; amount: number; id: string } | null)[];
  getStashChests(): number;
  setStashChests(chests: number): void;
  setStash(cells: ({ key: string; amount: number } | null)[]): void;
  setBag(cells: ({ key: string; amount: number } | null)[]): void;
  settleInventorySync(): Promise<void>;
  getInventorySyncStatus(): string;
  setHeroHealth(current: number): Promise<void>;
  placeHexobjectNextToHero(key: string): Promise<TestHexCoordinates>;
  routeToTokenOnServer(key: string): Promise<TestTokenRoute>;
  routeToHexOnServer(
    to: TestHexCoordinates,
    options?: TestHexRouteOptions,
  ): Promise<TestHexCoordinates[]>;
  isBattleEngaged(): boolean;
  finishBattle(outcome: 'victory' | 'defeat'): Promise<void>;
  giveHeroTheTurn(will?: number): Promise<void>;
  openBattleTask(): Promise<number>;
  getBattleHands(): {
    right: string | null;
    left: string | null;
    bag: string[];
    will: number;
  } | null;

  getBattleCollect(): {
    collecting: boolean;
    outcome: string | null;
    lootLeft: boolean;
    heroHex: TestHexCoordinates | null;
    heroFreeHexes: TestHexCoordinates[];
    graves: {
      columnIndex: number;
      rowIndex: number;
      examined: boolean;
      standHexes: TestHexCoordinates[];
    }[];
    items: {
      columnIndex: number;
      rowIndex: number;
      itemKey: string;
      amount: number;
      standHexes: TestHexCoordinates[];
      besideHero: boolean;
    }[];
  } | null;

  getBattleSnapshot(): {
    round: number;
    phase: string;
    activeId: string;
    order: string[];
    draws: Record<string, number>;
    turnWill: number;
    reaction: { stage: 'block' | 'aim'; attackerId: string; defenderId: string } | null;
    creatures: {
      id: string;
      side: string;
      hp: number;
      maxHp: number;
      columnIndex: number;
      rowIndex: number;
    }[];
    wounds: Record<string, TestHexCoordinates[]>;
    heroDistances: Record<string, number>;
    placedShields: number;
    revealedShields: number;
    heroFreeNeighbours: TestHexCoordinates[];
    terrain: Record<string, number>;
    terrainByHex: Record<string, string>;
    aimOptions: TestHexCoordinates[];
  } | null;
  giveEnemyTheTurn(): Promise<void>;
  crowdTheHero(adjacent?: number, far?: number): Promise<void>;
  holdTheWindowOpen(extraMs: number): Promise<void>;
  getBattleHexPoint(columnIndex: number, rowIndex: number): { x: number; y: number } | null;

  previewPortalOpening(coordinates: TestHexCoordinates): TestPortalPreview;

  getGroundItems(): TestGroundItem[];
  getChests(): TestChest[];
  isLootFlying(): boolean;
  tryOpenChest(coordinates: TestHexCoordinates): Promise<void>;
  getTrader(key?: string): TestTrader | null;
  getListings(): ({ key: string; amount: number; unitPrice: number } | null)[];
  getOpenTrader(): string | null;
  getWalletCoins(): number;
  setTrader(fixture: TestTraderFixture): Promise<void>;
  getQuests(): TestQuests;
  getQuestBoard(): TestQuestBoard | null;
  followQuestApproach(route: TestHexCoordinates[]): Promise<void>;
  getOpenQuestBoard(): boolean;
  setQuests(fixture: TestQuestFixture): Promise<void>;
  getQuestField(): TestQuestField | null;
  getQuestHexPoint(columnIndex: number, rowIndex: number): { x: number; y: number } | null;
}

export interface TestRenderStats {
  liveApps: number;
  sharedTickerListeners: number;
  heroTokenSettled: boolean | null;
}
