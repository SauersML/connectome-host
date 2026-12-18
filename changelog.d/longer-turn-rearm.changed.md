- A resident's turn that ends on a transient failure, such as a lost network, is
  sent again after ten waits of 2 minutes, sixteen of 10 minutes and nine of an
  hour, 35 waits and twelve hours in all, instead of after 2, 8 and 32 minutes. A
  new message still starts a try at once. The recipe's `agent.rearmMs` sets other
  waits, in ms, or `false` for none.
