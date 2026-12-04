// Every template added after the original set must draw an HD frame in at
// most BUDGET_RATIO times the slowest original template's time, so premium
// effects can't quietly slow down the worker's export.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATE_IDS } from '../src/index.js';
import { benchTemplates, BASELINE_TEMPLATES, BUDGET_RATIO } from '../tools/bench.js';

const added = TEMPLATE_IDS.filter((id) => !BASELINE_TEMPLATES.includes(id));

test(`new templates draw within ${BUDGET_RATIO}x the slowest original template`, { skip: !added.length }, () => {
  const { times, slowest, budget } = benchTemplates(added, { rounds: 1 });
  for (const id of added) {
    assert.ok(times[id] <= budget, `${id}: ${times[id].toFixed(1)} ms/frame, budget ${budget.toFixed(1)} (slowest original ${slowest.toFixed(1)})`);
  }
});
