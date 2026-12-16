- A session switch whose session can't be opened, such as one whose store is
  refused, no longer leaves the agent stopped, with the next start opening that
  same session. The host goes back to the session it left and says why the
  switch failed. (#498)
