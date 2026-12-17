-- Added automatically by functions/api/caws/index.ts (ensureCawsTable) when
-- the column is missing. The share card is a 1200x630 JPEG data URL, drawn in
-- the editor's browser at /admin/caws (src/lib/rookery/card.ts).
ALTER TABLE caws ADD COLUMN card TEXT;
