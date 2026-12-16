- Recipes accept `agent.stopSequences`, a list of strings that end the agent's
  reply where the model writes one, such as `"Human: user: "` for a model that
  writes the next speaker's turn itself (#805). Nothing changes for a recipe
  that leaves it out.
