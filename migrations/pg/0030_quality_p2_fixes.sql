-- Preserve benchmark-derived device_perf scores when accepting an appeal,
-- while continuing to recompute deduction-based tracks (firefly, deep_ai).
CREATE OR REPLACE FUNCTION quality_resolve(appeal text, accepted boolean, note text, who text)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
  a gizlet_review_appeals%ROWTYPE;
  v_track text;
  amended jsonb;
  points integer;
BEGIN
  IF coalesce(who, '') = '' OR coalesce(trim(note), '') = '' OR accepted IS NULL THEN
    RETURN false;
  END IF;
  UPDATE gizlet_review_appeals
     SET status = CASE WHEN accepted THEN 'accepted' ELSE 'rejected' END,
         resolution = note,
         resolved_by = who,
         resolved_at = now()
   WHERE id = appeal AND status = 'open'
   RETURNING * INTO a;
  IF NOT FOUND THEN RETURN false; END IF;
  IF accepted THEN
    SELECT track INTO v_track FROM gizlet_review_jobs WHERE id = a.job_id;
    PERFORM 1 FROM gizlet_reviews WHERE job_id = a.job_id FOR UPDATE;
    SELECT coalesce(jsonb_agg(f ORDER BY ord), '[]'::jsonb),
           greatest(0, 100 - coalesce(sum((f->>'deduction')::integer), 0))
      INTO amended, points
      FROM gizlet_reviews r,
           jsonb_array_elements(r.findings) WITH ORDINALITY AS x(f, ord)
     WHERE r.job_id = a.job_id AND f->>'rule' <> a.rule;
    UPDATE gizlet_reviews
       SET meta = CASE WHEN meta ? 'original' THEN meta ELSE meta || jsonb_build_object(
             'original', jsonb_build_object('score', score, 'summary', summary, 'findings', findings)
           ) END,
           findings = amended,
           score = CASE WHEN v_track = 'device_perf' THEN score ELSE points END,
           grade = CASE WHEN v_track = 'device_perf' THEN grade ELSE quality_grade(points) END,
           summary = CASE WHEN v_track = 'device_perf' THEN summary ELSE '' END
     WHERE job_id = a.job_id;
  END IF;
  RETURN true;
END $$;
