-- Perf: slim list views + batched reader counts (mirrors novel-sanctuary's
-- 20270102000000_novel_list_view_reader_count.sql). Rollback:
--   DROP FUNCTION IF EXISTS manga_sanctuary.reader_counts();
--   DROP FUNCTION IF EXISTS manga_sanctuary.reader_count(uuid);
--   DROP VIEW IF EXISTS manga_sanctuary.chapter_list;
--   DROP VIEW IF EXISTS manga_sanctuary.manga_list;
BEGIN;

-- Hot-path indexes (IF NOT EXISTS: safe to re-run)
CREATE INDEX IF NOT EXISTS chapters_manga_order_idx
  ON manga_sanctuary.chapters (manga_id, volume_number NULLS FIRST, chapter_number);
CREATE INDEX IF NOT EXISTS reading_progress_manga_idx
  ON manga_sanctuary.reading_progress (manga_id);
-- (manga_approved_created_idx was applied live but duplicates the existing
-- idx_manga_approved_created; dropped in a follow-up, not recreated here.)

-- Catalog view: no description, no per-row embeds of chapters/ratings/progress.
CREATE OR REPLACE VIEW manga_sanctuary.manga_list
WITH (security_invoker = on) AS
SELECT
  m.id, m.title, m.alt_titles, m.cover_url, m.status, m.manga_type, m.language,
  m.is_approved, m.created_at, m.author_id,
  a.name  AS author_name,
  ar.name AS artist_name,
  COALESCE(g.genres, ARRAY[]::text[]) AS genres,
  COALESCE(t.tags,   ARRAY[]::text[]) AS tags,
  COALESCE(c.chapter_count, 0)::int   AS chapter_count,
  r.avg_rating,
  COALESCE(r.rating_count, 0)::int    AS rating_count
FROM manga_sanctuary.manga m
LEFT JOIN manga_sanctuary.authors a  ON a.id  = m.author_id
LEFT JOIN manga_sanctuary.artists ar ON ar.id = m.artist_id
LEFT JOIN (SELECT manga_id, count(*) AS chapter_count
           FROM manga_sanctuary.chapters GROUP BY manga_id) c ON c.manga_id = m.id
LEFT JOIN (SELECT manga_id, round(avg(rating)::numeric, 2) AS avg_rating, count(*) AS rating_count
           FROM manga_sanctuary.ratings GROUP BY manga_id) r ON r.manga_id = m.id
LEFT JOIN (SELECT mg.manga_id, array_agg(ge.name ORDER BY ge.name) AS genres
           FROM manga_sanctuary.manga_genres mg
           JOIN manga_sanctuary.genres ge ON ge.id = mg.genre_id GROUP BY mg.manga_id) g ON g.manga_id = m.id
LEFT JOIN (SELECT mt.manga_id, array_agg(tg.name ORDER BY tg.name) AS tags
           FROM manga_sanctuary.manga_tags mt
           JOIN manga_sanctuary.tags tg ON tg.id = mt.tag_id GROUP BY mt.manga_id) t ON t.manga_id = m.id;

GRANT SELECT ON manga_sanctuary.manga_list TO anon, authenticated;

-- Chapter list view: everything EXCEPT the `pages` JSONB (every page URL of
-- every chapter was being shipped to render a title list). page_count replaces
-- the client-side `pages.length > 0` "readable in-app" check.
CREATE OR REPLACE VIEW manga_sanctuary.chapter_list
WITH (security_invoker = on) AS
SELECT
  id, manga_id, chapter_number, chapter_title, external_url, release_date,
  volume_number, volume_title, strip_url, stitch_status,
  COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(pages) = 'array' THEN pages END), 0)::int AS page_count
FROM manga_sanctuary.chapters;

GRANT SELECT ON manga_sanctuary.chapter_list TO anon, authenticated;

CREATE OR REPLACE FUNCTION manga_sanctuary.reader_count(p_manga_id uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, manga_sanctuary
AS $$ SELECT count(*)::int FROM manga_sanctuary.reading_progress rp
      JOIN manga_sanctuary.manga m ON m.id = rp.manga_id AND m.is_approved
      WHERE rp.manga_id = p_manga_id; $$;

CREATE OR REPLACE FUNCTION manga_sanctuary.reader_counts()
RETURNS TABLE(manga_id uuid, reader_count int) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, manga_sanctuary
AS $$ SELECT rp.manga_id, count(*)::int FROM manga_sanctuary.reading_progress rp
      JOIN manga_sanctuary.manga m ON m.id = rp.manga_id AND m.is_approved
      GROUP BY rp.manga_id; $$;

REVOKE ALL ON FUNCTION manga_sanctuary.reader_count(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION manga_sanctuary.reader_counts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION manga_sanctuary.reader_count(uuid), manga_sanctuary.reader_counts() TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
