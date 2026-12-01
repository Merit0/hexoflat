UPDATE "heroes"
SET "data" = "data" - ARRAY['heroSteps', 'currentHealth', 'maxHealth', 'kills', 'heroLocation', 'attack', 'defense', 'currentEnergy', 'maxEnergy', 'imgPath'];--> statement-breakpoint
DELETE FROM "expedition_blobs"
WHERE "key" IN ('progress', 'hero-store');
