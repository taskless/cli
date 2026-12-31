import { describe, expect, it } from "vitest";

import { getServedRecipeText } from "../src/prompts/recipes";

// #771: these are where a new rule first meets real code, so they name the
// two commands that show one rule's findings and every rule's count.
describe.each(["create-sg-rule", "create-vale-rule"])(
  "the %s recipe",
  (topic) => {
    it("tries the finished rule on real code with both check flags", () => {
      const recipe = getServedRecipeText(topic, {});
      const report = recipe?.slice(recipe.indexOf("ry it on real"));
      expect(report).toContain("check --json --rule=<id>`");
      expect(report).toContain("check --json --summary`");
    });
  }
);
