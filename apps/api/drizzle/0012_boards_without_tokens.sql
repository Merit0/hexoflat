UPDATE "expedition_blobs"
SET "data" = (("data"::jsonb) #- '{board,tokens}' #- '{board,removed}')::text
WHERE "key" LIKE 'srv-world:%';--> statement-breakpoint
UPDATE "expedition_blobs"
SET "data" = (
  jsonb_set(
    ("data"::jsonb) #- '{board,board,tokens}',
    '{board,exit}',
    (
      SELECT "door" -> 'at'
      FROM jsonb_array_elements(("data"::jsonb) -> 'board' -> 'board' -> 'tokens') AS "door"
      WHERE "door" ->> 'key' = 'camping-entrance'
      LIMIT 1
    )
  )
)::text
WHERE "key" = 'srv-quest'
  AND EXISTS (
    SELECT 1
    FROM jsonb_array_elements(("data"::jsonb) -> 'board' -> 'board' -> 'tokens') AS "door"
    WHERE "door" ->> 'key' = 'camping-entrance'
  );
