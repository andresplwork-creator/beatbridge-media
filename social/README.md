# BeatBridge social publisher

Publishes the posts in `schedule.json` at their time, for free, from GitHub Actions (workflow "Social publisher", every 15 minutes).

- `schedule.json`: the calendar. A post is published only when `approved` is true and its time has arrived. A post more than 6 hours late is marked as missed and never published in a burst.
- `posted.json`: what has been published or missed. Written by the workflow.
- `publish.mjs`: the publisher. Instagram is implemented (image, carousel, reel).

Secrets needed in the repository (Settings > Secrets and variables > Actions): `IG_USER_ID`, `IG_ACCESS_TOKEN`.
The Instagram token lasts about 60 days and has to be renewed before it expires.

To test without publishing: Actions > Social publisher > Run workflow, with "dry_run" ticked.
