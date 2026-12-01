ALTER TABLE indexing_jobs ADD COLUMN commit_sha varchar(40);
ALTER TABLE projects ADD COLUMN published_commit_sha varchar(40);
