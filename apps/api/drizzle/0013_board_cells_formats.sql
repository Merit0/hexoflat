UPDATE "expedition_blobs"
SET "data" = jsonb_set("data"::jsonb, '{format}', '"board-cells"')::text
WHERE "key" LIKE 'srv-world:%'
  AND ("data"::jsonb) ->> 'format' = 'board-field'
  AND NOT (("data"::jsonb) -> 'board' ? 'tokens');--> statement-breakpoint
UPDATE "expedition_blobs"
SET "data" = jsonb_set("data"::jsonb, '{format}', '"static-board-cells"')::text
WHERE "key" LIKE 'srv-world:%'
  AND ("data"::jsonb) ->> 'format' = 'static-board-field'
  AND NOT (("data"::jsonb) -> 'board' ? 'tokens')
  AND NOT (("data"::jsonb) -> 'board' ? 'removed');--> statement-breakpoint
UPDATE "expedition_blobs"
SET "data" = jsonb_set("data"::jsonb, '{version}', '3')::text
WHERE "key" = 'srv-quest'
  AND ("data"::jsonb) ->> 'version' = '2'
  AND NOT ((("data"::jsonb) -> 'board' -> 'board') ? 'tokens');
