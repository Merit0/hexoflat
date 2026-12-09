const PARTICIPANT_FIELDS = new Set(['pos', 'hp', 'maxHp', 'hands', 'bag']);
const STATE_FIELDS = new Set(['creatures', 'field', 'placedShields']);
const BATTLE_STATE = /[\\/]battle[\\/]battle-state\.(d\.)?ts$/;
const START_BATTLE = /[\\/]battle[\\/]start-battle\.(d\.)?ts$/;
const BUILDERS = new Map([
  ['startBattle', START_BATTLE],
  ['battleStateSchema', BATTLE_STATE],
]);
const ALIAS = 2097152;
const LOOKUPS = new Set([
  'creatureById',
  'participantById',
  'participantsOf',
  'participantsOnSide',
]);

function partsOf(checker, type) {
  const plain = checker.getNonNullableType(type);
  return plain.isUnion() ? plain.types : [plain];
}

function has(checker, type, name) {
  return partsOf(checker, type).some((part) => !!checker.getPropertyOfType(part, name));
}

function declaredInBattleState(checker, type, name) {
  return partsOf(checker, type).some((part) =>
    (checker.getPropertyOfType(part, name)?.declarations ?? []).some((declaration) =>
      BATTLE_STATE.test(declaration.getSourceFile().fileName),
    ),
  );
}

function isState(checker, type) {
  return has(checker, type, 'activeId') && has(checker, type, 'tokenSecret');
}

function isProjectionOrLayout(checker, type) {
  if (has(checker, type, 'viewer') && has(checker, type, 'activeId')) return true;
  const layout = has(checker, type, 'creatures') && has(checker, type, 'field');
  return layout && !has(checker, type, 'activeId');
}

function unwrap(node) {
  let at = node;
  while (['TSNonNullExpression', 'TSAsExpression', 'ChainExpression'].includes(at.type))
    at = at.expression;
  return at;
}

function callbackSource(param) {
  const fn = param.parent;
  if (!fn || !['ArrowFunctionExpression', 'FunctionExpression'].includes(fn.type)) return null;
  if (!fn.params.includes(param)) return null;
  const call = fn.parent;
  if (call?.type !== 'CallExpression' || call.callee.type !== 'MemberExpression') return null;
  return call.callee.object;
}

function sourceOfVariable(sourceCode, identifier) {
  for (let scope = sourceCode.getScope(identifier); scope; scope = scope.upper) {
    const variable = scope.set.get(identifier.name);
    if (!variable) continue;
    const definition = variable.defs[0];
    if (definition?.type === 'Parameter') return callbackSource(definition.name);
    if (definition?.type !== 'Variable' || definition.parent.kind !== 'const') return null;
    const loop = definition.parent.parent;
    if (loop?.type === 'ForOfStatement') return loop.right;
    return definition.node.init;
  }
  return null;
}

export const noBattleStorageAccess = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Tests build a battle only through the shared test entry and read it through participants.ts or the projection.',
    },
    messages: {
      storage:
        'Do not touch battle storage `{{name}}` in a test: read and set it through battle/participants.ts or the projection.',
      build:
        'Do not build battle state in a test: use the shared test entry (battle/battle-entry-test-setup.ts).',
    },
    schema: [],
  },
  create(context) {
    const services = context.sourceCode.parserServices;
    if (!services?.program) return {};
    const checker = services.program.getTypeChecker();
    const typeOf = (node) => checker.getTypeAtLocation(services.esTreeNodeToTSNodeMap.get(node));

    function exempt(node, depth = 0) {
      if (!node || depth > 12) return false;
      const type = typeOf(node);
      if (isProjectionOrLayout(checker, type)) return true;
      if (isState(checker, type)) return false;
      const at = unwrap(node);
      if (at.type === 'MemberExpression') return exempt(at.object, depth + 1);
      if (at.type === 'ArrayExpression')
        return at.elements.length > 0 && at.elements.every((item) => exempt(item, depth + 1));
      if (at.type === 'CallExpression') {
        if (at.callee.type === 'MemberExpression') return exempt(at.callee.object, depth + 1);
        const lookup = at.callee.type === 'Identifier' && LOOKUPS.has(at.callee.name);
        return lookup && exempt(at.arguments[0], depth + 1);
      }
      if (at.type !== 'Identifier') return false;
      const source = sourceOfVariable(context.sourceCode, at);
      return source ? exempt(source, depth + 1) : false;
    }

    function stored(type, name, exempted) {
      if (!declaredInBattleState(checker, type, name)) return false;
      if (STATE_FIELDS.has(name)) return isState(checker, type);
      return PARTICIPANT_FIELDS.has(name) && !exempted();
    }

    return {
      MemberExpression(node) {
        if (node.computed || node.property.type !== 'Identifier') return;
        const { name } = node.property;
        if (!stored(typeOf(node.object), name, () => exempt(node.object))) return;
        context.report({ node: node.property, messageId: 'storage', data: { name } });
      },
      ObjectPattern(node) {
        const source = callbackSource(node);
        const type = typeOf(node);
        for (const property of node.properties) {
          if (property.type !== 'Property' || property.key.type !== 'Identifier') continue;
          const { name } = property.key;
          if (!stored(type, name, () => !!source && exempt(source))) continue;
          context.report({ node: property.key, messageId: 'storage', data: { name } });
        }
      },
      ObjectExpression(node) {
        const contextual = checker.getContextualType(services.esTreeNodeToTSNodeMap.get(node));
        if (!contextual || !isState(checker, contextual)) return;
        for (const property of node.properties) {
          if (property.type !== 'Property' || property.key.type !== 'Identifier') continue;
          if (STATE_FIELDS.has(property.key.name))
            context.report({ node: property.key, messageId: 'build' });
        }
      },
      Identifier(node) {
        const declared = BUILDERS.get(node.name);
        if (!declared) return;
        const parent = node.parent;
        if (['ImportSpecifier', 'ExportSpecifier'].includes(parent.type)) return;
        if (parent.type === 'MemberExpression' && parent.property === node) return;
        let symbol = checker.getSymbolAtLocation(services.esTreeNodeToTSNodeMap.get(node));
        if (symbol && symbol.flags & ALIAS) symbol = checker.getAliasedSymbol(symbol);
        const declarations = symbol?.declarations ?? [];
        if (!declarations.some((d) => declared.test(d.getSourceFile().fileName))) return;
        context.report({ node, messageId: 'build' });
      },
    };
  },
};

export default { rules: { 'no-battle-storage-access': noBattleStorageAccess } };
