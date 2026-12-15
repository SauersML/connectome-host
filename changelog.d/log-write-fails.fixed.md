- **A full disk no longer ends the host.** A write to `headless.log` or
  `tui-error.log` that failed ended the process, so every host on a full disk
  went down at its next log line and again at each restart. A headless host
  now runs on with its lines on stderr, says so there, and goes back to the
  file within a MiB of lines once it can be written; the TUI runs on without
  its log. (#689)
