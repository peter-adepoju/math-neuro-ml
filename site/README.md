# The MAMBA course website

The website is built from the files in this folder and published with GitHub Pages. 

## Accounts and where learner data lives

There is no database. A learner signs in with Google and everything the site keeps for them is a file in **their own
Google Drive**, in a folder called "MAMBA notebook":

| What | File | Written by |
|---|---|---|
| Lessons completed, self-check answers, marks | `MAMBA progress.json` | `static/js/progress.js` |
| A Doc and a Word copy of each notebook page | one pair per page | `static/js/nbdrive.js` |

`static/js/gauth.js` is the only module that talks to Google: it holds the hour-long access token, finds the folder,
and makes authorised Drive calls. Learners are asked for the `drive.file` scope alone, so the site can reach the files
it made for them and nothing else in their Drive.

Three consequences worth knowing before changing any of this:

- **A tutor cannot read a learner's Drive.** `drive.file` never reaches a file another person's browser created. A
  learner shares their one progress file from the "My progress" page, and only then does it appear on the dashboard.
  The dashboard therefore asks staff — and only staff — for the wider `drive.readonly` scope on their own account.
- **A learner can edit a file they own**, marks included. The dashboard keeps the tutor's own copy in
  `MAMBA marks.json` in the tutor's Drive, and that is the authoritative record.
- **The project brief is a Google Doc the instructor owns** (`project_doc_url` in `course.yaml`), released by sharing
  it in Drive. A static site cannot hide text from the browser that fetched it, so the gate has to be Google's.

Set `google_client_id`, `tutor_email`, `staff` and `project_doc_url` in `course.yaml`. With `google_client_id` empty
the site runs signed-out and progress stays in each learner's browser.
