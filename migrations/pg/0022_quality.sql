-- A publication marker is set by indexRelease, never by a mirror repair. Existing releases stay unscored.
ALTER TABLE releases ADD COLUMN quality_revision integer;

CREATE TABLE gizlet_review_jobs (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  seq bigserial UNIQUE NOT NULL,
  repo text NOT NULL REFERENCES gizlets(repo) ON DELETE CASCADE ON UPDATE CASCADE,
  tag text NOT NULL, revision integer NOT NULL, file text NOT NULL,
  target text NOT NULL, tier text NOT NULL, sha256 text NOT NULL,
  source text NOT NULL CHECK (source IN ('auto','manual')), actor text,
  dry_run boolean NOT NULL DEFAULT false,
  judger_name text NOT NULL DEFAULT 'Firefly', judger_version text NOT NULL DEFAULT '1.0.0',
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','retry','complete','failed','stale')),
  stage text NOT NULL DEFAULT 'queued', attempts integer NOT NULL DEFAULT 0,
  error text, neurons double precision NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  available_at timestamptz NOT NULL DEFAULT now(), started_at timestamptz, finished_at timestamptz
);
CREATE UNIQUE INDEX quality_one_active ON gizlet_review_jobs(repo,tag,revision,file,dry_run)
  WHERE status IN ('queued','running','retry');
CREATE UNIQUE INDEX quality_one_publication ON gizlet_review_jobs(repo,tag,revision,file,sha256) WHERE source='auto';
CREATE INDEX quality_work ON gizlet_review_jobs(status,available_at,seq);
CREATE INDEX quality_by_package ON gizlet_review_jobs(repo,tag,revision,file,seq DESC) WHERE NOT dry_run;
CREATE INDEX quality_by_target ON gizlet_review_jobs(repo,target,tier,seq DESC) WHERE NOT dry_run AND status='complete';

CREATE TABLE gizlet_reviews (
  job_id text PRIMARY KEY REFERENCES gizlet_review_jobs(id) ON DELETE CASCADE,
  score integer NOT NULL CHECK(score BETWEEN 0 AND 100), grade text NOT NULL,
  summary text NOT NULL, findings jsonb NOT NULL CHECK (jsonb_typeof(findings)='array'),
  meta jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE gizlet_review_appeals (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  job_id text NOT NULL REFERENCES gizlet_reviews(job_id) ON DELETE CASCADE,
  rule text NOT NULL, author text REFERENCES "user"(id) ON DELETE SET NULL,
  message text NOT NULL CHECK(char_length(message) BETWEEN 1 AND 2000),
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','accepted','rejected')),
  resolution text, resolved_by text, created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz,
  UNIQUE(job_id,rule)
);
CREATE INDEX quality_appeal_status ON gizlet_review_appeals(status,created_at);
CREATE TABLE quality_daily_usage (
  day date PRIMARY KEY, neurons double precision NOT NULL CHECK(neurons >= 0)
);

-- Jobs keep the package identity even after pruning an R2 mirror. Public readers also check current visibility.
CREATE VIEW quality_scores AS
 SELECT DISTINCT ON (j.repo,j.tag,j.revision,j.file) j.repo,j.tag,j.revision,j.file,j.target,j.tier,j.sha256,
        j.seq,r.score,r.grade,j.id AS job_id
 FROM gizlet_review_jobs j JOIN gizlet_reviews r ON r.job_id=j.id
 WHERE j.status='complete' AND NOT j.dry_run
 ORDER BY j.repo,j.tag,j.revision,j.file,j.seq DESC;

-- A durable outbox, written atomically with the first ready transition. Queue dispatch is retriable.
CREATE FUNCTION quality_on_publication() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO gizlet_review_jobs (repo,tag,revision,file,target,tier,sha256,source)
  SELECT p.repo,p.tag,p.revision,p.file,p.target,p.tier,p.sha256,'auto'
    FROM packages p WHERE p.repo=NEW.repo AND p.tag=NEW.tag AND p.revision=NEW.revision
      AND p.object IS NOT NULL AND p.sha256 IS NOT NULL AND p.file LIKE '%.gzl'
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;
CREATE TRIGGER quality_ready AFTER UPDATE OF status ON releases FOR EACH ROW
  WHEN (NEW.status='ready' AND OLD.status IS DISTINCT FROM NEW.status AND NEW.mirrored AND NEW.quality_revision=NEW.revision)
  EXECUTE FUNCTION quality_on_publication();

-- Manual operations are accessible only through the authenticated dashboard worker.
CREATE FUNCTION quality_enqueue(k text,t text,rev integer,f text,digest text,who text,trial boolean)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE job text;
BEGIN
  IF coalesce(who,'')='' THEN RETURN NULL; END IF;
  INSERT INTO gizlet_review_jobs (repo,tag,revision,file,target,tier,sha256,source,actor,dry_run)
  SELECT p.repo,p.tag,p.revision,p.file,p.target,p.tier,p.sha256,'manual',who,trial
    FROM packages p JOIN releases r USING(repo,tag,revision) JOIN gizlets g USING(repo)
    WHERE p.repo=k AND p.tag=t AND p.revision=rev AND p.file=f AND p.sha256=digest AND p.object IS NOT NULL
      AND r.status='ready' AND r.mirrored AND g.visibility <> 'blocked' AND p.file LIKE '%.gzl'
  ON CONFLICT (repo,tag,revision,file,dry_run) WHERE status IN ('queued','running','retry')
  DO UPDATE SET id=gizlet_review_jobs.id RETURNING id INTO job;
  RETURN job;
END $$;

CREATE FUNCTION quality_retry(job text) RETURNS text LANGUAGE sql AS $$
  UPDATE gizlet_review_jobs j SET status='queued', stage='queued', updated_at=now(), available_at=now(),
    finished_at=NULL, error=NULL
  WHERE j.id=job AND j.status='failed'
    AND EXISTS (SELECT 1 FROM packages p JOIN releases r USING(repo,tag,revision) JOIN gizlets g USING(repo)
      WHERE (p.repo,p.tag,p.revision,p.file,p.sha256)=(j.repo,j.tag,j.revision,j.file,j.sha256)
        AND r.status='ready' AND r.mirrored AND g.visibility <> 'blocked' AND p.object IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM gizlet_review_jobs n WHERE (n.repo,n.tag,n.revision,n.file,n.dry_run)=(j.repo,j.tag,j.revision,j.file,j.dry_run) AND n.seq>j.seq)
  RETURNING j.id
$$;

CREATE FUNCTION quality_grade(points integer) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN points>=95 THEN 'A+' WHEN points>=90 THEN 'A' WHEN points>=80 THEN 'B'
              WHEN points>=70 THEN 'C' WHEN points>=60 THEN 'D' ELSE 'F' END
$$;

-- An accepted appeal removes only the cited deduction. Keep the model's original output private for audit.
CREATE FUNCTION quality_resolve(appeal text, accepted boolean, note text, who text) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE a gizlet_review_appeals%ROWTYPE; amended jsonb; points integer;
BEGIN
  IF coalesce(who,'')='' OR coalesce(trim(note),'')='' OR accepted IS NULL THEN RETURN false; END IF;
  UPDATE gizlet_review_appeals SET status=CASE WHEN accepted THEN 'accepted' ELSE 'rejected' END,
    resolution=note,resolved_by=who,resolved_at=now() WHERE id=appeal AND status='open' RETURNING * INTO a;
  IF NOT FOUND THEN RETURN false; END IF;
  IF accepted THEN
    PERFORM 1 FROM gizlet_reviews WHERE job_id=a.job_id FOR UPDATE;
    SELECT coalesce(jsonb_agg(f ORDER BY ord),'[]'::jsonb), greatest(0,100-coalesce(sum((f->>'deduction')::integer),0))
      INTO amended,points FROM gizlet_reviews r, jsonb_array_elements(r.findings) WITH ORDINALITY AS x(f,ord)
      WHERE r.job_id=a.job_id AND f->>'rule' <> a.rule;
    UPDATE gizlet_reviews SET meta=CASE WHEN meta ? 'original' THEN meta ELSE meta || jsonb_build_object('original',
      jsonb_build_object('score',score,'summary',summary,'findings',findings)) END,
      findings=amended,score=points,grade=quality_grade(points),summary='' WHERE job_id=a.job_id;
  END IF;
  RETURN true;
END $$;
