import { expect, test } from "vitest";

import { container, pruneFilters, svg } from "../src/internal/svg";

test("pruneFilters drops unused filters past 32 and keeps those in use", () => {
  const cache = new Map<string, string>();
  for (let i = 0; i < 33; i++) {
    container().append(svg("filter", { id: `f-${i}` }));
    cache.set(`k${i}`, `f-${i}`);
  }
  const user = document.createElement("div");
  user.style.setProperty("--lg-filter", 'url("#f-3")');
  document.body.append(user);

  pruneFilters(cache, (id) => id);

  expect([...cache.values()]).toEqual(["f-3"]);
  expect(document.getElementById("f-3")).not.toBeNull();
  expect(document.getElementById("f-30")).toBeNull();
  user.remove();
});
