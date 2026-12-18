- A resident's turn that ends on a transient failure, such as a lost network, is
  sent again after ten waits of 2 minutes, sixteen of 10 minutes and nine of an
  hour, 35 waits and twelve hours in all, instead of after 2, 8 and 32 minutes. A
  new message still starts a try at once. The recipe's `agent.rearmMs` sets other
  waits, in ms, or `false` for none.
- While such a turn only waits to be sent again, its agent counts as idle:
  `connectome send` sends at once instead of holding the message until the wait
  is over, and an armed restart or update, `--exit-when-idle` and a parent's
  update no longer wait for it. A stop or restart drops the wait, as it did
  before: the message then stays unanswered until something else wakes the agent.
