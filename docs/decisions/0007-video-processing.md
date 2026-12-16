# 0007: Video evidence processed by the background worker

- **Status:** Accepted (Rod, Dec 16, 2026: background worker).
- **Spec:** Field types ("video", all in scope); Operator step 4 ("Take the required photos and
  videos with the in-app camera"); Media upload queue; Dataset layout ("evidence/ approved photos
  and video (metadata scrubbed)"); Evidence capture > AI-assisted review.

## Context

Videos need what photos already get: a metadata-scrubbed copy for datasets and Claude's check.
Claude reads images, not video, so the check needs still frames.

## Options

- **A (chosen): background worker with ffmpeg.** The worker image installs ffmpeg. For each received
  video it re-packs the video stream without re-encoding (no quality loss), drops every metadata
  tag, chapter and audio track, and pulls three frames (1/6, 1/2 and 5/6 of the clip). Claude checks
  the three frames together. Phones do no extra work, and the result doesn't depend on the browser.
- **B: frames taken in the browser while recording.** No server tool, but frames would come from
  the device (they could be swapped or skipped), and the metadata would still need scrubbing on the
  server.
- **C: no automatic check for video.** People review videos without Claude's flags.

## Consequences

- The worker image is larger (Debian `ffmpeg` package). CI checks that the image contains ffmpeg,
  and the unit tests run the real ffmpeg on a synthetic clip that carries a title, a location tag, a
  chapter and sound, and assert that none of them survive.
- Only the fields a container format always writes remain: the muxer's bare name (`Lavf`, no
  version), MP4's file-type brands and neutral per-stream defaults, and WebM's stream duration.
- Releases ship the scrubbed `.webm` or `.mp4` (whatever the phone recorded), never the original.
- In-app video is 1280×720 at 2.5 Mbit/s, no sound, at most 60 seconds (about 19 MB).
