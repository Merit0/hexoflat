const FACADE = new Set(['hexobject', 'hiddenObject']);
const TILE_MODEL = /[\\/]map[\\/]models[\\/]hex-tile-model\.(d\.)?ts$/;

function readsTileFacade(services, node, name) {
  const checker = services.program.getTypeChecker();
  const tsNode = services.esTreeNodeToTSNodeMap.get(node);
  const type = checker.getNonNullableType(checker.getTypeAtLocation(tsNode));
  const parts = type.isUnion() ? type.types : [type];
  return parts.some((part) =>
    (checker.getPropertyOfType(part, name)?.declarations ?? []).some((declaration) =>
      TILE_MODEL.test(declaration.getSourceFile().fileName),
    ),
  );
}

function keyName(property) {
  if (property.computed) return null;
  if (property.key.type === 'Identifier') return property.key.name;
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
        if (node.computed || node.property.type !== 'Identifier') return;
        const { name } = node.property;
        if (!FACADE.has(name) || !readsTileFacade(services, node.object, name)) return;
        context.report({ node: node.property, messageId: 'facade', data: { name } });
      },
      ObjectPattern(node) {
        for (const property of node.properties) {
          if (property.type !== 'Property') continue;
          const name = keyName(property);
          if (!name || !FACADE.has(name) || !readsTileFacade(services, node, name)) continue;
          context.report({ node: property.key, messageId: 'facade', data: { name } });
        }
      },
    };
  },
};

export default { rules: { 'no-tile-token-read': noTileTokenRead } };
