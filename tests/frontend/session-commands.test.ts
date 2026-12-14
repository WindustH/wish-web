import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultShortcuts,
  readShortcuts,
} from "@wish-web/src/core/shortcuts.ts";
import { ExitSequence } from "@wish-web/src/domain/chat/exitSequence.ts";
import {
  parseSessionCommand,
  resolveCommandModel,
  commandEfforts,
  validateCommandEffort,
} from "@wish-web/src/features/sessions/sessionCommands.ts";

test("navigation defaults distinguish case, leave sequence unset and validate persisted keys", () => {
  const defaults = defaultShortcuts();
  assert.equal(defaults.navigation.exitSequence, "");
  assert.equal(defaults.navigation.keys.down, "j");
  assert.equal(defaults.navigation.keys.back, "q");
  assert.equal(
    readShortcuts({ navigation: { keys: { down: "q" } } }).navigation.keys.back,
    "",
    "existing custom q wins over the new default",
  );
  assert.equal(defaults.navigation.keys.nextMessage, "J");
  const restored = readShortcuts({
    navigation: {
      enabled: false,
      keys: { focus: "x", down: "x", command: "bad" },
      exitSequence: "ji",
      sequenceTimeout: 4000,
    },
  });
  assert.equal(restored.navigation.enabled, false);
  assert.equal(restored.navigation.keys.focus, "x");
  assert.equal(restored.navigation.keys.down, "");
  assert.equal(restored.navigation.keys.command, defaults.navigation.keys.command);
  assert.equal(restored.navigation.sequenceTimeout, 2000);
  assert.equal(
    readShortcuts({ navigation: { exitSequence: "a", sequenceTimeout: NaN } })
      .navigation.exitSequence,
    "",
  );
});
test("exit sequences only consume their contiguous typed prefix within the configured interval", () => {
  const sequence = new ExitSequence();
  assert.equal(sequence.press("j", "hello", 5, 5, "ji", 300, 100), 0);
  assert.equal(sequence.press("i", "helloj", 6, 6, "ji", 300, 200), 1);
  sequence.press("j", "hello", 5, 5, "ji", 300, 300);
  assert.equal(
    sequence.press("i", "helloj", 6, 6, "ji", 300, 700),
    0,
    "slow typing remains literal",
  );
  sequence.press("j", "hello", 5, 5, "ji", 300, 800);
  assert.equal(
    sequence.press("i", "helloXj", 7, 7, "ji", 300, 850),
    0,
    "intervening edits invalidate",
  );
  sequence.press("j", "hello", 5, 5, "ji", 300, 900);
  assert.equal(
    sequence.press("i", "helloj", 0, 0, "ji", 300, 950),
    0,
    "moving caret invalidates",
  );
  sequence.press("j", "", 0, 0, "jji", 300, 1000);
  sequence.press("j", "j", 1, 1, "jji", 300, 1050);
  sequence.press("j", "jj", 2, 2, "jji", 300, 1100);
  assert.equal(
    sequence.press("i", "jjj", 3, 3, "jji", 300, 1150),
    2,
    "overlapping prefix retains the longest match",
  );
});
test("model arguments resolve exact ids including slashes and require provider qualification on ambiguity", () => {
  const provider = (id: string) => ({
    id,
    models: {},
    reasoning_efforts: {},
    enabled: true,
    preset: "",
    model_catalog_available: false,
  });
  const choices = ["one", "two"].map((id) => ({
    provider: provider(id),
    model: { id: "org/model" },
  }));
  assert.equal(resolveCommandModel("org/model", choices).length, 2);
  assert.equal(
    resolveCommandModel("two/org/model", choices)[0]?.provider.id,
    "two",
  );
  assert.equal(resolveCommandModel("model", choices).length, 0);
  assert.deepEqual(parseSessionCommand(":btw why is this so?"), {
    name: "btw",
    args: ["why", "is", "this", "so?"],
    question: "why is this so?",
  });
  const choice = {
    provider: provider("one"),
    model: {
      id: "x",
      reasoning_required: true,
      reasoning_efforts: { high: 1, max: 2 },
    },
  };
  assert.deepEqual(commandEfforts(choice), ["high", "max"]);
  assert.equal(validateCommandEffort("none", choice), false);
  assert.equal(validateCommandEffort("custom", choice), false);
  assert.deepEqual(
    commandEfforts({
      provider: provider("one"),
      model: { id: "x", supports_reasoning: false },
    }),
    ["none"],
  );
});
