DELETE FROM "expedition_blobs" AS "blob"
WHERE "blob"."key" = (
  SELECT 'srv-world:' || ("index"."data"::jsonb ->> 'cave')
  FROM "expedition_blobs" AS "index"
  WHERE "index"."expedition_id" = "blob"."expedition_id" AND "index"."key" = 'srv-index'
)
AND NOT EXISTS (
  SELECT 1
  FROM "expedition_members" AS "member"
  JOIN "hero_aggregates" AS "progress"
    ON "progress"."hero_id" = "member"."hero_id" AND "progress"."kind" = 'progress'
  WHERE "member"."expedition_id" = "blob"."expedition_id"
    AND position(substr("blob"."key", 11) IN "progress"."state"::text) > 0
);
--> statement-breakpoint
UPDATE "expedition_blobs"
SET "data" = ("data"::jsonb - 'cave')::text
WHERE "key" = 'srv-index' AND "data"::jsonb ? 'cave';
