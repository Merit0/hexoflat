import type { MathQuestion } from '@hexoflat/engine/knowledge/math';

const OPERATION_SIGN = { multiply: '×', divide: '÷' } as const;

export function mathExpression({
  lhs,
  rhs,
  operation,
}: Pick<MathQuestion, 'lhs' | 'rhs' | 'operation'>): string {
  return `${lhs} ${OPERATION_SIGN[operation]} ${rhs}`;
}
