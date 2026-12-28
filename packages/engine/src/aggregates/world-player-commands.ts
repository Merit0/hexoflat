import { z } from 'zod';
import { EHexActionType } from '../enums/hex-action-type';
import { LOCATION_KEYS } from '../registry/location-key';
import { TOKEN_ACTIONS } from '../token-interaction/analyse-interaction';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';

const coordinates = z.object({
  columnIndex: z.number().int().min(0).max(255),
  rowIndex: z.number().int().min(0).max(255),
});
const KNOWN_KEYS: ReadonlySet<string> = new Set(Object.values(HEXOBJECT_KEYS));
const clientHint = z
  .object({
    tool: z
      .object({
        dragging: z.boolean(),
        itemId: z.string().min(1).max(256).optional(),
        hover: coordinates.strict().nullable(),
        active: z
          .string()
          .refine((key) => KNOWN_KEYS.has(key), 'unknown tool')
          .nullable(),
      })
      .strict(),
  })
  .strict();
const tokenId = z.string().min(1).max(256);
const base = { heroId: z.string().min(1) };
const onMap = { ...base, expectedMapId: z.string().min(1).max(128) };

export const WORLD_COMMAND_SCHEMAS = {
  WORLD_ENTER: z
    .object({
      type: z.literal('WORLD_ENTER'),
      payload: z.object({ ...base, locationKey: z.enum(LOCATION_KEYS) }).strict(),
    })
    .strict(),
  WORLD_MOVE_TO: z
    .object({
      type: z.literal('WORLD_MOVE_TO'),
      payload: z.object({ ...onMap, target: coordinates.strict() }).strict(),
    })
    .strict(),
  REQUEST_EFFORT_STEP: z
    .object({
      type: z.literal('REQUEST_EFFORT_STEP'),
      payload: z.object({ ...onMap, target: coordinates.strict() }).strict(),
    })
    .strict(),
  ANSWER_EFFORT_STEP: z
    .object({
      type: z.literal('ANSWER_EFFORT_STEP'),
      payload: z
        .object({
          ...onMap,
          challengeId: z.string().min(1).max(160),
          answer: z.number().int().min(0).max(1_000_000),
        })
        .strict(),
    })
    .strict(),
  WORLD_ACTION: z
    .object({
      type: z.literal('WORLD_ACTION'),
      payload: z
        .object({
          ...onMap,
          coordinates: coordinates.strict(),
          actionType: z.enum(EHexActionType).exclude([EHexActionType.ENTER]),
          toolKey: z.string().refine((key) => KNOWN_KEYS.has(key), 'unknown tool'),
          client: clientHint.optional(),
        })
        .strict(),
    })
    .strict(),
  WORLD_INTERACT: z
    .object({
      type: z.literal('WORLD_INTERACT'),
      payload: z.union([
        z.strictObject({
          ...onMap,
          toolId: tokenId,
          targetId: tokenId,
          action: z.enum(TOKEN_ACTIONS),
        }),
        z.strictObject({
          ...onMap,
          toolId: tokenId,
          cell: coordinates.strict(),
          action: z.literal('USE'),
        }),
      ]),
    })
    .strict(),
  WORLD_EXPIRE_PORTAL: z.strictObject({
    type: z.literal('WORLD_EXPIRE_PORTAL'),
    payload: z.strictObject({ ...onMap, originId: tokenId }),
  }),
  WORLD_TRAVEL: z
    .object({
      type: z.literal('WORLD_TRAVEL'),
      payload: z
        .object({
          ...onMap,
          via: z.discriminatedUnion('kind', [
            z.object({ kind: z.literal('exit') }).strict(),
            z.object({ kind: z.literal('gate'), coordinates: coordinates.strict() }).strict(),
          ]),
        })
        .strict(),
    })
    .strict(),
} as const;

export type TWorldCommandType = keyof typeof WORLD_COMMAND_SCHEMAS;
export type WorldPlayerCommand = z.infer<(typeof WORLD_COMMAND_SCHEMAS)[TWorldCommandType]>;

export const MAP_BOUND_WORLD_COMMANDS = [
  'WORLD_MOVE_TO',
  'REQUEST_EFFORT_STEP',
  'ANSWER_EFFORT_STEP',
  'WORLD_ACTION',
  'WORLD_INTERACT',
  'WORLD_TRAVEL',
  'WORLD_EXPIRE_PORTAL',
] as const satisfies readonly TWorldCommandType[];

export function isWorldCommandType(type: string): type is TWorldCommandType {
  return Object.hasOwn(WORLD_COMMAND_SCHEMAS, type);
}
