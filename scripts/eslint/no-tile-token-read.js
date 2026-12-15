const FACADE = new Set(['hexobject', 'hiddenObject']);
const TILE_MODEL = /[\\/]map[\\/]models[\\/]hex-tile-model\.(d\.)?ts$/;

function isTile(services, node) {
  const checker = services.program.getTypeChecker();
  const tsNode = services.esTreeNodeToTSNodeMap.get(node);
  const type = checker.getNonNullableType(checker.getTypeAtLocation(tsNode));
  const parts = type.isUnion() ? type.types : [type];
  return parts.some((part) =>
    (checker.getPropertyOfType(part, 'tokenId')?.declarations ?? []).some((declaration) =>
      TILE_MODEL.test(declaration.getSourceFile().fileName),
    ),
  );
}

function keyName(property) {
  if (!property.computed && property.key.type === 'Identifier') return property.key.name;
  return property.key.type === 'Literal' ? String(property.key.value) : null;
}

export const noTileTokenRead = {
  meta: {
    type: 'problem',
    docs: { description: 'Read a token through tokenOn(map, tile, layer), not through the tile.' },
    messages: {
      facade:
        'Do not read `{{name}}` from a tile: use tokenOn(map, tile, layer), or tile.tokenId / tile.coveredTokenId for presence.',
    },
    schema: [],
  },
  create(context) {
    const services = context.sourceCode.parserServices;
    if (!services?.program) return {};
    return {
      MemberExpression(node) {
        const name = keyName({ key: node.property, computed: node.computed });
        if (!FACADE.has(name) || !isTile(services, node.object)) return;
        context.report({ node: node.property, messageId: 'facade', data: { name } });
      },
      ObjectPattern(node) {
        for (const property of node.properties) {
          if (property.type !== 'Property') continue;
          const name = keyName(property);
          if (!name || !FACADE.has(name) || !isTile(services, node)) continue;
          context.report({ node: property.key, messageId: 'facade', data: { name } });
        }
      },
    };
  },
};

export default { rules: { 'no-tile-token-read': noTileTokenRead } };
