/**
 * NomNominate Cloud Functions — Phase 1.
 *
 * Phase 1 adds:
 *   - narrowBallot: de-dupe nominations, cap to ballotCap, handle confirm-pending flow.
 *   - confirmBallot: creator confirms the proposed ballot when count > ballotCap.
 *
 * Phase 1 also adds:
 *   - tabulateResults: run AHP aggregation via @nomnominate/ahp, write result.
 *
 * Region: us-east1 — matches the Firestore database region chosen at project setup.
 */
import { initializeApp } from 'firebase-admin/app';
import { onRequest } from 'firebase-functions/v2/https';

initializeApp();

export { narrowBallot } from './narrowBallot';
export { confirmBallot } from './confirmBallot';
export { tabulateResults } from './tabulateResults';

/** Health-check endpoint — confirms the Functions runtime is wired up. */
export const healthCheck = onRequest({ region: 'us-east1' }, (_req, res) => {
  res.json({ status: 'ok', service: 'NomNominate', phase: 1 });
});
