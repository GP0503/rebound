// Static configuration — edit when the college's branch list changes.
// A code never changes: listings and user profiles store the code, not the label.
// So relabel freely, but do not rename a code that is already in the database.
// `cse_ai_ml` keeps its old name because profiles may already use it.

export const BRANCHES = [
  { code: 'cse_ai_ml', label: 'B.Tech AI & DS' },
  { code: 'cse', label: 'B.Tech CSE' },
  { code: 'cse_cyber', label: 'B.Tech CSE (Cyber Security)' },
  { code: 'cse_iot', label: 'B.Tech CSE (IoT)' },
  { code: 'eee', label: 'B.Tech EEE' },
  { code: 'ece', label: 'B.Tech ECE' },
  { code: 'ece_vlsi', label: 'B.Tech ECE (VLSI Design)' },
  { code: 'it', label: 'B.Tech IT' },
  { code: 'bme', label: 'B.Tech Biomedical' },
  { code: 'chem', label: 'B.Tech Chemical' },
  { code: 'civil', label: 'B.Tech Civil' },
  { code: 'mech', label: 'B.Tech Mechanical' },
  { code: 'other', label: 'Other' },
] as const;

export const BRANCH_CODES = BRANCHES.map((b) => b.code);

export const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8] as const;
