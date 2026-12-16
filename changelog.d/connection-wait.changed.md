- When no call reaches the model provider at all, the turn is held and tried
  again for as long as that lasts: every two minutes at first, then less often,
  at most 10 minutes apart. It was tried after 2, 8 and 32 minutes and then
  given up, so its message stayed unanswered. After ten minutes the `hard-down`
  alert is raised once, which `modules.notices` passes on to the person who
  wrote. `/status` and the Health tab say "waiting for a connection".
