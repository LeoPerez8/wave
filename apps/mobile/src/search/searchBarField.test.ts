import assert from "node:assert/strict";
import { test } from "node:test";

import {
  clearSearchFilters,
  getSearchFilters,
  getSearchQuery,
  searchFieldEvents,
  searchFieldFocus,
  setSearchQuery,
  takeSearchField,
  toggleSearchBarFilter,
  type SearchFieldHandlers,
} from "./searchBarField.ts";

// Search's field and filter pills draw with the tab bar (#1936), outside the Search screen. The
// query and the filters are kept where both read them, and the screen takes the field's events.

/** Handlers that write down what they were told. */
const recorder = () => {
  const heard: string[] = [];
  const handlers: SearchFieldHandlers = {
    onChange: (text) => heard.push(`change:${text}`),
    onSubmit: () => heard.push("submit"),
    onLayout: () => heard.push("layout"),
    onDetach: () => heard.push("detach"),
    onFocusChange: (focused) => heard.push(focused ? "focus" : "blur"),
  };
  return { heard, handlers };
};

test("the screen hears the field's typing, submit, focus and layout while it holds the field", () => {
  const { heard, handlers } = recorder();
  const release = takeSearchField(handlers);
  searchFieldEvents.layout();
  searchFieldEvents.focusChange(true);
  searchFieldEvents.change("abba");
  searchFieldEvents.submit();
  searchFieldEvents.unmount();
  release();
  searchFieldEvents.change("ignored by the screen");
  assert.deepEqual(heard, ["layout", "focus", "change:abba", "submit", "detach"]);
  setSearchQuery("");
});

test("a field laid out before the screen takes it is reported at once, so its focus isn't lost", () => {
  searchFieldEvents.layout();
  const { heard, handlers } = recorder();
  const release = takeSearchField(handlers);
  assert.deepEqual(heard, ["layout"]);
  release();
  searchFieldEvents.unmount();
});

test("a field gone before the screen takes it isn't reported as laid out", () => {
  searchFieldEvents.layout();
  searchFieldEvents.unmount();
  const { heard, handlers } = recorder();
  const release = takeSearchField(handlers);
  assert.deepEqual(heard, []);
  release();
});

test("with no screen holding the field, typing still keeps the query", () => {
  searchFieldEvents.change("queen");
  assert.equal(getSearchQuery(), "queen");
  setSearchQuery("");
});

test("the filter pills turn on and off, and leaving Search turns them all off", () => {
  toggleSearchBarFilter("songs");
  toggleSearchBarFilter("albums");
  toggleSearchBarFilter("songs");
  assert.deepEqual(getSearchFilters(), ["albums"]);
  clearSearchFilters();
  assert.deepEqual(getSearchFilters(), []);
});

test("the field's focus is kept as it reports it, with or without a screen holding it", () => {
  searchFieldEvents.focusChange(true);
  assert.equal(searchFieldFocus.get(), true);
  const { handlers } = recorder();
  const release = takeSearchField(handlers);
  searchFieldEvents.focusChange(false);
  assert.equal(searchFieldFocus.get(), false);
  searchFieldEvents.focusChange(true);
  release();
});

test("a field leaving the window has no focus", () => {
  searchFieldEvents.focusChange(true);
  searchFieldEvents.unmount();
  assert.equal(searchFieldFocus.get(), false);
});
