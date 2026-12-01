# Upload workflow tour evaluation

The tour appears in an empty Chat for an indexed project. It follows the upload request, background indexing, and publication. Each stop opens its declaration in the source viewer. **Draft follow-up in Chat** fills the composer and leaves sending to the user.

`GET /api/projects/{projectId}/upload-tour` returns the published generation ID and three stops in tour order, each with a file ID, path, and inclusive one-based range. It returns HTTP 404 if the active snapshot lacks a unique declaration for any stop. An open tour continues to read its original file IDs after re-indexing.

## Runtime verification

On 2026-12-02, host PostgreSQL 16.2 with pgvector 0.6.2 and the local MiniLM embedding service indexed the pinned fixture below using the Phase 2 changes on base `47b900d`. The upload produced 273 files and 5,173 searchable chunks. The tour returned `ProjectController.uploadZip` at lines 87–94, `IndexingWorker.processJob` at lines 66–142, and `IndexingJobStateService.publish` at lines 128–152. A second user received HTTP 403.

Chromium opened all three highlights and drafted each follow-up in the focused Chat composer. After a 158-byte replacement ZIP published, Next and Back still opened the original ranges in the open tour at a 390-pixel viewport. A fresh tour request returned HTTP 404 and the mobile workspace announced the unavailable state. The PostgreSQL regression tests also cover an ambiguous generic overload and a replacement with the same paths but a missing declaration.

## First-time-user comparison

Create the same fixture for both groups with `git archive --format=zip -o upload-workflow.zip 47b900db3d975c63a4fe8af79e3147d3c4fa8874`. The ZIP is 515,122 bytes. Index it in a disposable project using the application build under test. Start each participant in an empty Chat for that fixture at the same viewport size.

Randomly assign people unfamiliar with the app and this codebase to the tour or control group. Use the same application build and working model provider for both. Hide the launch button in control sessions with Playwright's `page.addStyleTag({ content: '.upload-tour-launch { display: none }' })`. Leave Chat, Files, Search, and Analyze available in both groups.

Read this task to each participant. “Find the source declaration where an uploaded ZIP's index becomes available to search. Show the line that makes it available.” Start timing after reading the task. Score completion when the participant identifies `IndexingJobStateService.publish` and the assignment of the active generation. End incomplete attempts after 180 seconds.

Run the recorder from the repository root. For a new pilot, `prepare` creates ten anonymous assignments in run order, five per group. Enter the revision of the application build used in the sessions. Keep the assignment file with the facilitator and record sessions one at a time.

```powershell
python -m eval.upload_tour_study prepare eval/.cache/upload-tour-pilot/observations.json 974a4cd
Get-Content eval/.cache/upload-tour-pilot/observations.json
```

After each timed session, use the assigned participant ID and enter the observed completion time in seconds or `timeout`. Replace the placeholders with the observed values.

```powershell
python -m eval.upload_tour_study record eval/.cache/upload-tour-pilot/observations.json PARTICIPANT_ID ELAPSED_SECONDS
python -m eval.upload_tour_study record eval/.cache/upload-tour-pilot/observations.json PARTICIPANT_ID timeout
python -m eval.upload_tour_study summary eval/.cache/upload-tour-pilot/observations.json
```

Report each group's size, completion rate across all attempts, median time among completed attempts, and timeout count. Report the median as unavailable if nobody completes. Record the application revision and fixture revision with the results.

| Group | Size | Completion rate | Median completion time | Timeouts |
| --- | ---: | ---: | ---: | ---: |
| Control | Pending | Pending | Pending | Pending |
| Tour | Pending | Pending | Pending | Pending |
