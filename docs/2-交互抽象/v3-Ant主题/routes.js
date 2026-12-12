// Each entry names its parent page in the navigation hierarchy.
window.jobFitRouteParents = {
  S02: 'S01',
  S03: 'S02',
  S05: 'S04',
  S06: 'S05',
  S07: 'S04',
  S08: 'S07',
  S09: 'S07',
  S11: 'S04',
  S12: 'S11',
  S13: 'S12',
  S15: 'S14',
  S18: 'S15',
  S20: 'S01',
  S23: 'S07',
  S24: 'S07',
  S25: 'S07',
  S26: 'S09',
  S28: 'S13',
  S29: 'S14',
  S34: 'S04',
  S37: 'S07',
  S39: 'S01',
};

// These pages already provided a return action that skips an intermediate page.
window.jobFitBackDestinations = {
  ...window.jobFitRouteParents,
  S26: 'S07',
  S34: 'S04',
};
