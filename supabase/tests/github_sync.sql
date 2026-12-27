-- Run against an isolated database with the GitHub tables and functions.
BEGIN;
DO $$
DECLARE
  actor uuid := gen_random_uuid();
  w uuid := gen_random_uuid();
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  c uuid := gen_random_uuid();
  pr jsonb := '{"repository":"owner/repo","number":91,"title":"Fix","url":"https://github.com/owner/repo/pull/91","state":"merged","merged_at":"2026-12-27T08:41:19Z"}';
BEGIN
  INSERT INTO auth.users(id,email) VALUES(actor,actor || '@example.test');
  INSERT INTO workspaces(id,name,created_by) VALUES(w,'GitHub test',actor);
  INSERT INTO workspace_members(workspace_id,user_id,role) VALUES(w,actor,'admin') ON CONFLICT DO NOTHING;
  INSERT INTO github_integrations(workspace_id,merge_status) VALUES(w,'Fixed');
  INSERT INTO statuses(workspace_id,name) VALUES(w,'Fixed'),(w,'In progress') ON CONFLICT DO NOTHING;
  PERFORM github_record_pull_request(w,pr,'[]','merged');
  INSERT INTO items(id,workspace_id,created_by,title,status,description) VALUES
    (a,w,actor,'Fix (PR 91)','In progress','[PR](https://github.com/Owner/Repo/pull/91)'),
    (b,w,actor,'Related PR 910','In progress','https://github.com/owner/repo/pull/91'),
    (c,w,actor,'Fix PR #92','In progress','https://github.com/owner/repo/pull/92');
  ASSERT (SELECT state = 'merged' AND closes FROM pull_requests WHERE item_id=a);
  ASSERT (SELECT status='Fixed' FROM items WHERE id=a);
  ASSERT (SELECT state='merged' AND NOT closes FROM pull_requests WHERE item_id=b);
  ASSERT (SELECT status='In progress' FROM items WHERE id=b);
  ASSERT (SELECT state='unknown' AND closes FROM pull_requests WHERE item_id=c);
  pr := pr || '{"number":92,"url":"https://github.com/owner/repo/pull/92"}';
  PERFORM github_record_pull_request(w,pr,jsonb_build_array(jsonb_build_object('item_id',c,'status','Fixed')),'merged');
  PERFORM github_record_pull_request(w,pr || '{"state":"draft","merged_at":null}',jsonb_build_array(jsonb_build_object('item_id',c)),NULL);
  ASSERT (SELECT state='merged' FROM pull_requests WHERE item_id=c);
  ASSERT (SELECT status='Fixed' FROM items WHERE id=c);
END;
$$;
ROLLBACK;
